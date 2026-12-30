// Rules: docs/specs/010-audition/castings.md, Steering: the ten of the three ways to more are heard as well.
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest'
import { type MoreHeard, moreHeard } from '../../../../shared/casting/moreHeard'
import type { AudioJudgeTask } from '../../../../shared/types/audioJudge'
import { castingStudio } from './test/castingStudio'

let harbour: Awaited<ReturnType<typeof castingStudio>>
let game: string
let files: string[]

const send = (method: string, path: string, body?: object, moment = 'boat.docks') =>
  harbour.audition.call(`/games/${game}/sounds/${moment}/hearings${path}`, {
    method,
    ...harbour.owner,
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  })
const row = (tuning: object = {}) =>
  files.map((take, index) => ({ id: `s${index}`, take, semitones: 0, stretch: 1, ...tuning }))
const ask = async (sounds: readonly object[] = row()) => {
  const response = await send('POST', '', { sounds })
  return (await response.json<{ id: string | null }>()).id
}
const read = async (id: string | null) =>
  moreHeard.parse(await (await send('GET', `/${id}`)).json<MoreHeard>())
const hearing = async () => {
  const job = (await harbour.jobs()).find((one) => one.id.startsWith('more-'))
  if (job === undefined) throw new Error('nothing is to be heard')
  return { job, task: JSON.parse(job.task) as AudioJudgeTask }
}
const bentFiles = async () =>
  (await harbour.studio.env.STUDIO_ASSETS.list({ prefix: 'audition/heard/' })).objects

beforeAll(async () => {
  harbour = await castingStudio()
})
afterAll(() => harbour.dispose())
beforeEach(async () => {
  await harbour.db.prepare('DELETE FROM graphicsJobs').run()
  await harbour.db
    .prepare(
      `UPDATE auditionCasting SET endedAt = 1, state = 'stopped', inFlight = 0, wantsRoom = 0`,
    )
    .run()
  await harbour.setJudge(true)
  game = (await harbour.game()).id
  files = []
  for (const place of [30, 31])
    files.push(
      await harbour.audition.make(game, harbour.owner, {
        place,
        sound: harbour.strike(place).buffer,
      }),
    )
})

describe('ten more of a sound', () => {
  it('are heard in one hearing: the best first, and what does not fit says what it misses', async () => {
    const id = await ask()
    expect(await read(id)).toEqual({ state: 'hearing', why: null, sounds: [] })

    const { job } = await hearing()
    await harbour.doJob(job, { fit: (sound) => (sound === 's1' ? 0.9 : 0.3) })

    const { state, sounds } = await read(id)
    expect(state).toBe('done')
    expect(sounds).toMatchObject([
      { id: 's1', fits: true, misses: null, change: 'Make it drier.' },
      { id: 's0', fits: false },
    ])
    expect(sounds[1]?.misses?.ask).toMatch(/\?$/u)
  })

  it('are asked what the newest casting of the moment asked', async () => {
    const { begun } = await harbour.cast(game)
    const { questions } = await harbour.whole(game, begun[0]?.id ?? '')

    await ask()

    expect((await hearing()).task.questions).toEqual(questions)
  })

  it('are heard as they are bent, and leave no file behind', async () => {
    const id = await ask(row({ semitones: 4, stretch: 1.5 }))

    const { job, task } = await hearing()
    const [first] = task.takes
    const address = new URL(first?.url ?? '')
    const brought = await harbour.studio.request(address.pathname)
    const bytes = new Uint8Array(await brought.arrayBuffer())
    expect(brought.status).toBe(200)
    expect(bytes.length).toBeGreaterThan(harbour.strike(30).length * 1.4)
    expect(await bentFiles()).toHaveLength(2)

    await harbour.doJob(job)
    expect((await read(id)).state).toBe('done')
    expect(await bentFiles()).toEqual([])
  })

  it('say why nobody could hear them', async () => {
    const id = await ask(row({ semitones: 1 }))
    const { job } = await hearing()
    await harbour.setJob(job.id, { status: 'failed', error: 'out of memory' })

    expect(await read(id)).toEqual({ state: 'failed', why: 'out of memory', sounds: [] })
    expect(await bentFiles()).toEqual([])
  })

  it('stay as they are without a judge: nothing is queued, and nobody asks the writer', async () => {
    await harbour.setJudge(false)

    const response = await send('POST', '', { sounds: row() })

    expect(response.status).toBe(200)
    expect(await response.json()).toEqual({ id: null })
    expect(await harbour.jobs()).toEqual([])
  })
})

describe('what is refused', () => {
  it('is a sound of nowhere, a moment without one, and more than ten', async () => {
    const lost = { id: 'x', take: `${'0'.repeat(64)}.wav`, semitones: 0, stretch: 1 }
    const [one] = row()
    const eleven = Array.from({ length: 11 }, (_, index) => ({ ...one, id: `s${index}` }))

    expect((await send('POST', '', { sounds: [lost] })).status).toBe(400)
    expect((await send('POST', '', { sounds: eleven })).status).toBe(400)
    expect((await send('POST', '', { sounds: [one, one] })).status).toBe(400)
    expect((await send('POST', '', { sounds: row() }, 'nowhere')).status).toBe(404)
  })

  it('is the hearing of another game', async () => {
    const id = await ask()
    game = (await harbour.game()).id

    expect((await send('GET', `/${id}`)).status).toBe(404)
    expect((await send('GET', '/more-nothing')).status).toBe(404)
  })
})
