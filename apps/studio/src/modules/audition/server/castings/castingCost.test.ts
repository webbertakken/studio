// Rules: DECISIONS.md (2026-12-22, the database that fell over): a look and a step read a few rows, however many
// castings and jobs there have been, and the page of a game reads no more for the castings that were made in it.
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { countedDatabase } from '../../../../test/worker/countedDatabase'
import { startStudioWorker } from '../../../../test/worker/studioWorker'
import { auditionDatabase, Games } from '../games'
import { Castings } from './castings'
import { CastingStore } from './castingStore'
import { castingStudio } from './test/castingStudio'

/** As many as a year of casting may leave. */
const ENDED = 2_000
const JOBS = 5_000

let harbour: Awaited<ReturnType<typeof castingStudio>>
let game: string
let casting: string

const costOf = async (work: (env: typeof harbour.studio.env) => Promise<unknown>) => {
  const { cost, db } = countedDatabase(harbour.db)
  await work({ ...harbour.studio.env, STUDIO_DB: db })
  return cost.rows
}
const read = async () => {
  const row = await harbour.db
    .prepare('SELECT * FROM auditionGame WHERE id = ?')
    .bind(game)
    .first<Parameters<typeof Games.read>[1]>()
  if (row === null) throw new Error('no game')
  return costOf((env) =>
    Games.read(auditionDatabase(env.STUDIO_DB), { ...row, pushedAt: null }, 'owns'),
  )
}

beforeAll(async () => {
  harbour = await castingStudio({}, { start: startStudioWorker })
  game = (await harbour.game()).id
  casting = (await harbour.cast(game)).begun[0]?.id ?? ''
  const numbers = (most: number) =>
    `WITH RECURSIVE n(i) AS (SELECT 1 UNION ALL SELECT i + 1 FROM n WHERE i < ${most})`
  await harbour.db.batch([
    harbour.db.prepare(`INSERT INTO auditionCasting ${numbers(ENDED)}
      SELECT 'old-' || i, gameId, 'moment-' || (i % 40), subject, 'done', brief, work, result, NULL, NULL, 1, 0, 0, 0, 0, i, 0, 0,
        startedBy, i, i FROM n, auditionCasting WHERE id = '${casting}'`),
    harbour.db.prepare(`INSERT INTO auditionCastingTake (castingId, id, file) ${numbers(ENDED)}
      SELECT 'old-' || i, '1a-1', 'old.wav' FROM n`),
    harbour.db.prepare(`INSERT INTO graphicsJobs (id, gameId, kind, status) ${numbers(JOBS)}
      SELECT 'job-' || i, 'audition', 'sound', 'done' FROM n`),
  ])
})
afterAll(() => harbour.dispose())

describe('what a casting costs, in rows read', () => {
  it('is one for a look, and a handful for a step that has a sound to finish', async () => {
    const look = await costOf((env) =>
      CastingStore.read(auditionDatabase(env.STUDIO_DB), game, casting),
    )
    expect(look).toBe(1)

    const [first] = await harbour.jobs()
    if (first === undefined) throw new Error('nothing is queued')
    await harbour.setJob(first.id, { status: 'done', ext: 'wav' })
    await harbour.studio.env.STUDIO_ASSETS.put(
      `audition/sound/${first.id}/latest.wav`,
      harbour.strike(1),
    )
    expect(await costOf((env) => Castings.jobEnded(env, first.id))).toBeLessThan(60)
  })

  it('is the takes of the casting for a hearing', async () => {
    const hearing = await harbour.toHearing(casting)
    await harbour.setJob(hearing.id, { status: 'done', result: harbour.answerTo(hearing) })

    expect(await costOf((env) => Castings.jobEnded(env, hearing.id))).toBeLessThan(300)
  })

  it('is a few rows for the clock when nothing is left alone', async () => {
    expect(await costOf((env) => Castings.onTheClock(env, new Date()))).toBeLessThan(10)
  })

  it('is, for the page of its game, the ten that were chosen', async () => {
    const { takes } = await harbour.whole(game, casting)
    expect(takes.length).toBeGreaterThan(40)

    const withCastings = await read()
    await harbour.db.batch([
      harbour.db.prepare('DELETE FROM auditionCastingTake'),
      harbour.db.prepare('DELETE FROM auditionCasting'),
    ])

    expect(withCastings).toBe(await read())
    const listed = await harbour.db.prepare('SELECT count(*) AS n FROM auditionTake').first('n')
    expect(listed).toBe(10)
  })
})

/** The other tests of castings keep their database in memory, so here one of each kind runs whole on the real one. */
describe('on the real D1 and the real bucket', () => {
  it('sounds are cast to their end', async () => {
    const { id } = await harbour.game()
    const cast = (await harbour.cast(id)).begun[0]?.id ?? ''

    await harbour.finish(cast)

    const { state, shortlist, passes } = await harbour.whole(id, cast)
    expect(state).toBe('done')
    expect(shortlist).toHaveLength(10)
    expect(passes).toHaveLength(2)
  })

  it('songs are cast to their end', async () => {
    await harbour.setJudge(true, 'music')
    const { id } = await harbour.musicGame()
    const asked = { subject: 'music', moments: ['harbour'] }
    const cast = (await harbour.cast(id, asked)).begun[0]?.id ?? ''

    await harbour.finish(cast)

    const { state, shortlist, passes } = await harbour.whole(id, cast)
    expect(state).toBe('done')
    expect(shortlist).toHaveLength(8)
    expect(passes).toHaveLength(3)
  })
})
