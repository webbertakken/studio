/**
 * The workers-and-jobs proof against a running studio (`yarn dev`, or any host given as the first
 * argument): a fake worker registers like a fresh install, the owner approves it, it connects on
 * the frozen worker wire, is offered a job the owner creates, completes it with a real PNG, and the
 * asset downloads. Then a judge is added to the registry and a sound is heard. It speaks the protocol only; it is never a second studio-worker.
 *
 * Usage: `yarn fake-worker [http://localhost:5400]`
 */
import { createHash } from 'node:crypto'
import { z } from 'zod'
import { Wav } from '../src/shared/audition/ear/wav.ts'
import { FAKE_JUDGE, heardByNobody } from './fakeEar.ts'
import { FAKE_WORKER_MODEL, fakeWorkerStudio, log, readJson, until } from './fakeWorkerWire.ts'

const studioBase = process.argv[2] ?? 'http://localhost:5400'
const ownerEmail = process.env.STUDIO_OWNER_EMAIL ?? 'owner@studio.test'
const studio = fakeWorkerStudio(studioBase, ['image', 'audio_judge'])
const { generationBase } = studio

const createdJob = z.object({ id: z.string(), gameId: z.string(), kind: z.string() })
const jobRow = z.object({ id: z.string(), status: z.string(), claimedBy: z.string().nullable() })

const heard = z.object({
  status: z.string(),
  result: z.object({ takes: z.array(z.object({ answers: z.record(z.string(), z.number()) })) }),
})

/** A sound is brought in, a judge is asked, the worker hears it by the address it was given, and the answer is read. */
const hear = async (cookie: string, worker: Awaited<ReturnType<typeof studio.connect>>) => {
  const send = (method: string, path: string, body: unknown) =>
    fetch(`${generationBase}${path}`, {
      method,
      headers: { 'content-type': 'application/json', cookie },
      body: JSON.stringify(body),
    })
  await send('POST', '/models', FAKE_JUDGE)
  await send('PUT', '/model-roles/defaults/judge_sound', {
    modelId: FAKE_JUDGE.id,
    reason: 'a fake worker proof',
  })
  const wav = Wav.write({ rate: 16_000, samples: new Float32Array(1600).fill(0.2) })
  const file = `${createHash('sha256').update(wav).digest('hex')}.wav`
  await fetch(`${generationBase}/hearings/files/${file}`, {
    method: 'PUT',
    headers: { cookie },
    body: wav,
  })
  const { id } = await readJson(
    await send('POST', '/hearings', {
      subject: 'sound',
      brief: 'Harbour Lights: a crate is set down on the quay.',
      questions: [{ id: 'knock', ask: 'Is it a dry knock on wood?', wants: 'yes' }],
      captions: [],
      notes: 1,
      takes: [{ id: 'one', file }],
    }),
    z.object({ id: z.string() }),
    'Ask for a hearing',
  )
  const claim = await worker.nextClaim()
  if (claim.jobId !== id) throw new Error(`offered ${claim.jobId}, not the hearing ${id}`)
  worker.send({ type: 'accept', jobId: id })
  worker.send({ type: 'completeJson', jobId: id, result: await heardByNobody(claim.task) })
  await until(async () => {
    const response = await fetch(`${generationBase}/hearings/${id}`, { headers: { cookie } })
    return heard.safeParse(await response.json()).data?.status === 'done'
  }, 'The hearing')
  log(`hearing ${id} is done: a take was brought in and answered`)
}

async function main() {
  const cookie = await studio.ownerCookie(ownerEmail)
  const { workerId, authToken } = await studio.register(cookie)
  const worker = await studio.connect(workerId, authToken)
  try {
    const job = await readJson(
      await fetch(`${generationBase}/jobs/create`, {
        method: 'POST',
        headers: { 'content-type': 'application/json', cookie },
        body: JSON.stringify({
          model: FAKE_WORKER_MODEL,
          task: { kind: 'image', prompt: 'a fake worker proof' },
        }),
      }),
      createdJob,
      'Create job',
    )
    log(`created job ${job.id}`)
    await studio.completeThrough({ workerId, authToken }, worker, job.id, 'a fake worker proof')
    const done = await readJson(
      await fetch(`${generationBase}/jobs/${job.id}`, { headers: { cookie } }),
      jobRow,
      'Read job',
    )
    if (done.status !== 'done') throw new Error(`job ${job.id} is ${done.status}, expected done`)
    log(`job ${job.id} is done, claimed by ${done.claimedBy ?? 'nobody'}`)

    const asset = await fetch(
      `${generationBase}/assets/${job.gameId}/${job.kind}/${job.id}/latest.png`,
    )
    const bytes = new Uint8Array(await asset.arrayBuffer())
    if (!asset.ok || bytes[1] !== 0x50 || bytes[2] !== 0x4e || bytes[3] !== 0x47)
      throw new Error(`asset download: HTTP ${asset.status}, ${bytes.length} bytes, not a PNG`)
    log(`asset ${job.gameId}/${job.kind}/${job.id} downloads as a PNG (${bytes.length} bytes)`)
    await hear(cookie, worker)
    log('PASS')
  } finally {
    worker.stop()
  }
}

main().catch((error: unknown) => {
  process.stderr.write(
    `[fake-worker] FAIL ${error instanceof Error ? error.message : String(error)}\n`,
  )
  process.exitCode = 1
})
