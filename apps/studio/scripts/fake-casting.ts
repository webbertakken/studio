/**
 * A whole casting against a running studio (`yarn dev`): Harbour Lights, a game that does not exist, is pushed, a
 * casting is begun for one of its moments, and a fake worker makes every sound and hears it, until ten stand; or every
 * song of a place with music, until eight do. It speaks the protocol only: its sounds are plain strikes, some of them
 * spoiled, its songs hold no music, and its judge hears nothing.
 *
 * Usage: `yarn workspace @studio/app fake-casting [sound|music] [http://localhost:5400]`
 */
import { z } from 'zod'
import { Wav } from '../src/shared/audition/ear/wav.ts'
import { docks, harbour, sheetOf } from '../src/shared/audition/harbourLights.fixture.ts'
import { type CastingLine, castingLine, wholeCasting } from '../src/shared/casting/castingApi.ts'
import { FAKE_JUDGE, heardByNobody } from './fakeEar.ts'
import { fakeWorkerStudio, log, readJson } from './fakeWorkerWire.ts'

const subject = process.argv[2] === 'music' ? 'music' : 'sound'
const studioBase =
  process.argv.slice(2).find((one) => one.startsWith('http')) ?? 'http://localhost:5400'
const ownerEmail = process.env.STUDIO_OWNER_EMAIL ?? 'owner@studio.test'
const studio = fakeWorkerStudio(studioBase, ['sound', 'music', 'audio_judge'], {
  sound: ['initAudioUrl'],
})
const audition = `${studioBase}/api/v1/audition`

const RATE = 44_100
const soundTask = z.object({
  kind: z.literal('sound'),
  prompt: z.string(),
  seed: z.number().default(1),
  seconds: z.number().default(1),
})

const musicTask = z.object({
  kind: z.literal('music'),
  caption: z.string(),
  seed: z.number().default(1),
})

/** An MP3 by its first bytes, and no music. */
const songOf = ({ seed, caption }: z.infer<typeof musicTask>): Uint8Array<ArrayBuffer> =>
  new Uint8Array([0xff, 0xfb, 0x90, 0x00, ...new TextEncoder().encode(`${seed} ${caption}`)])

/** What a machine makes of a job, or null when it is to be heard. */
const madeOf = (task: unknown) => {
  const sound = soundTask.safeParse(task)
  if (sound.success)
    return {
      bytes: strike(sound.data),
      contentType: 'audio/wav',
      ext: 'wav',
      prompt: sound.data.prompt,
    }
  const song = musicTask.safeParse(task)
  return song.success
    ? { bytes: songOf(song.data), contentType: 'audio/mpeg', ext: 'mp3', prompt: song.data.caption }
    : null
}

/** A strike in the tone of its seed; of each twenty one is silent, one is flat at full scale and one breaks off. */
const strike = ({ seed, seconds, prompt }: z.infer<typeof soundTask>): Uint8Array<ArrayBuffer> => {
  const kind = (seed + prompt.length) % 20
  const level = kind === 0 ? 0 : kind === 1 ? 6 : 0.5
  const fall = kind === 2 ? 5 : 0.04 + (seed % 7) / 100
  return Wav.write({
    rate: RATE,
    samples: Float32Array.from({ length: RATE * seconds }, (_, index) => {
      const at = index / RATE
      return (
        level *
        Math.exp(-at / fall) *
        Math.sin(2 * Math.PI * (200 + (seed % 3_000) + prompt.length) * at)
      )
    }),
  })
}

const inWords = (question: { readonly ask: string; readonly wants: string } | null | undefined) =>
  question ? `"${question.ask}" (${question.wants})` : 'nothing'

const main = async () => {
  const cookie = await studio.ownerCookie(ownerEmail)
  const send = <Answer>(
    method: string,
    url: string,
    body: unknown,
    answer: z.ZodType<Answer>,
    headers = {},
  ) =>
    fetch(url, {
      method,
      headers: { 'content-type': 'application/json', cookie, ...headers },
      body: JSON.stringify(body),
    }).then((response) => readJson(response, answer, `${method} ${url}`))
  await send('POST', `${studio.generationBase}/models`, FAKE_JUDGE, z.unknown()).catch(() =>
    log('the judge is there already'),
  )
  await send(
    'PUT',
    `${studio.generationBase}/model-roles/defaults/judge_${subject}`,
    { modelId: FAKE_JUDGE.id, reason: 'a fake casting' },
    z.unknown(),
  )

  const { game, key } = await send(
    'POST',
    `${audition}/games`,
    { name: 'Harbour Lights' },
    z.object({ game: z.object({ id: z.string() }), key: z.string() }),
  )
  const { picture: _, ...moment } = {
    picture: undefined,
    ...(subject === 'sound' ? docks : harbour),
  }
  await send(
    'POST',
    `${audition}/push`,
    { sheet: sheetOf({ moments: [moment] }), files: {} },
    z.unknown(),
    { authorization: `Bearer ${key}` },
  )

  const { workerId, authToken } = await studio.register(cookie)
  const worker = await studio.connect(workerId, authToken)
  const started = Date.now()
  const { begun } = await send(
    'POST',
    `${audition}/games/${game.id}/castings`,
    { subject, moments: [moment.id] },
    z.object({ begun: z.array(z.object({ id: z.string() })) }),
  )
  const casting = `${audition}/games/${game.id}/castings/${begun[0]?.id}`
  const look = async () =>
    readJson(await fetch(`${casting}/progress`, { headers: { cookie } }), castingLine, 'Look')

  let line: CastingLine = await look()
  let said = ''
  const say = () => {
    const words = `${line.says}${line.waits === null ? '' : ` (${line.waits})`}; shortlist ${line.shortlist.length}, good ${line.good ?? 'unknown'}`
    const isNews = words.replaceAll(/\d+ of \d+/gu, '') !== said.replaceAll(/\d+ of \d+/gu, '')
    said = words
    if (isNews) log(words)
  }
  const over = new AbortController()
  /** Every job of the queue: a local studio may still hold older ones. */
  const works = async () => {
    while (!over.signal.aborted) {
      const claim = await worker.nextClaim()
      worker.send({ type: 'accept', jobId: claim.jobId })
      const made = madeOf(claim.task)
      if (made !== null)
        await studio.completeWith({ workerId, authToken }, claim.jobId, made, made.prompt)
      else
        worker.send({
          type: 'completeJson',
          jobId: claim.jobId,
          result: await heardByNobody(claim.task),
        })
      worker.send({ type: 'readyForMore' })
    }
  }
  const faults: string[] = []
  const working = works()
  working.catch((error: unknown) => {
    faults.push(String(error))
  })
  try {
    while (line.endedAt === null) {
      say()
      await new Promise((resolve) => setTimeout(resolve, 500))
      if (faults.length > 0) throw new Error(`the worker stopped: ${faults.join()}`)
      line = await look()
    }
    say()
    const whole = await readJson(
      await fetch(casting, { headers: { cookie } }),
      wholeCasting,
      'Read',
    )
    log(`${whole.state} after ${Math.round((Date.now() - started) / 1000)} s`)
    for (const [index, { ideas, ready, gated, lost }] of whole.passes.entries())
      log(
        `pass ${index + 1}: ${ideas.length} ideas, ${ready + gated + lost} takes, ${gated} turned away by the gate, ${lost} lost, ${ready} heard`,
      )
    log(`the ${whole.shortlist.length}, ${whole.inFront} of them in front:`)
    for (const one of whole.shortlist)
      log(
        `  ${one.rank}. ${one.name} (${one.take}), fit ${one.fit}, best at ${inWords(one.best[0])}, worst at ${inWords(one.worst)}`,
      )
    log('left out, and why:')
    const reasons = Map.groupBy(
      whole.takes.filter((one) => !one.isListed),
      (one) => one.left ?? 'no reason',
    )
    for (const [why, takes] of [...reasons].toSorted(
      ([, one], [, other]) => other.length - one.length,
    ))
      log(`  ${takes.length} x ${why}`)
    if (whole.state !== 'done' || whole.shortlist.length === 0)
      throw new Error(`it ended as ${whole.state}`)
    log('PASS')
  } finally {
    over.abort()
    worker.stop()
  }
}

main().then(
  () => process.exit(0),
  (error: unknown) => {
    process.stderr.write(
      `[fake-casting] FAIL ${error instanceof Error ? error.message : String(error)}\n`,
    )
    process.exit(1)
  },
)
