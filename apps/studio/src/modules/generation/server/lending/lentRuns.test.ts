// Rules: worker-pool.md (Lent runs), generation-queue.md (Reading the queue).
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest'
import { createGraphicsDatabase } from '../../../../server/db/graphicsClient'
import type { LentRun } from '../../../../shared/types/lentRun'
import type { GlobalJobView, JobCount } from '../../../../shared/types/worker'
import {
  OWNER_EMAIL,
  type StudioWorker,
  startStudioWorker,
} from '../../../../test/worker/studioWorker'
import { keepLentRuns, SILENT_AFTER_MS } from './lentRuns'

const MINUTE = 60_000
const NAME = 'vitest run src/secret'

let studio: StudioWorker
let owner: string
let member: string

const ago = (minutes: number): string => new Date(Date.now() - minutes * MINUTE).toISOString()

const lentRun = (overrides: Partial<LentRun> = {}): LentRun => ({
  id: 'r1',
  lentTo: 'Desk',
  name: NAME,
  repository: 'repo',
  startedAt: ago(5),
  endedAt: null,
  exitCode: null,
  why: null,
  ...overrides,
})

const keep = (runs: ReadonlyArray<LentRun>, now = Date.now(), workerId = 'w1') =>
  keepLentRuns(createGraphicsDatabase(studio.env.STUDIO_DB), workerId, runs, now)

const get = (path: string, cookie = owner) =>
  studio.request(`/api/v1/generation/jobs/${path}`, { cookie })

const listed = async (query = '?lent=include', cookie = owner): Promise<GlobalJobView[]> =>
  (await (await get(`all${query}`, cookie)).json<{ jobs: GlobalJobView[] }>()).jobs

const counted = async (query = '?lent=include'): Promise<JobCount[]> =>
  (await (await get(`counts${query}`)).json<{ counts: JobCount[] }>()).counts

const queued = (id: string, updatedAt: string) =>
  studio.env.STUDIO_DB.prepare(
    `INSERT INTO graphicsJobs (id, gameId, status, lastWorkerId, updatedAt) VALUES (?, 'game', 'done', 'w1', ?)`,
  )
    .bind(id, updatedAt)
    .run()

beforeAll(async () => {
  studio = await startStudioWorker()
  owner = await studio.signIn(OWNER_EMAIL)
  await studio.request('/api/v1/invites', {
    method: 'POST',
    cookie: owner,
    body: JSON.stringify({ email: 'member@studio.test', role: 'member' }),
  })
  member = await studio.signIn('member@studio.test')
})

beforeEach(async () => {
  await studio.env.STUDIO_DB.batch([
    studio.env.STUDIO_DB.prepare('DELETE FROM lentRun'),
    studio.env.STUDIO_DB.prepare('DELETE FROM graphicsJobs'),
  ])
})

afterAll(async () => {
  await studio.dispose()
})

describe('a lent run on Jobs', () => {
  it('stands among the jobs by when it began, with its name for the owner', async () => {
    await queued('older', ago(9))
    await queued('newer', ago(1))
    await keep([lentRun()])

    const jobs = await listed()

    expect(jobs.map((job) => job.prompt ?? job.id)).toEqual(['newer', NAME, 'older'])
    expect(jobs[1]).toMatchObject({
      gameId: '_lent',
      status: 'claimed',
      claimedBy: 'w1',
      model: 'repo',
      resultPath: null,
      lent: { to: 'Desk', exitCode: null },
    })
    expect(jobs[0]?.lent).toBeNull()
  })

  it('shows no one else what it is', async () => {
    await keep([lentRun({ endedAt: ago(1), exitCode: null, why: `broke at ${NAME}` })])

    const [run] = await listed('?lent=include', member)

    expect(run).toMatchObject({
      isPrivate: true,
      status: 'failed',
      claimedBy: 'w1',
      prompt: null,
      model: null,
      lastError: null,
      lent: { to: 'Desk', exitCode: null },
    })
    expect(JSON.stringify(run)).not.toContain('secret')
    expect(run?.id).toMatch(/^private-/u)
  })

  it('is left out unless asked for, as no agent can mend one', async () => {
    await queued('job', ago(1))
    await keep([lentRun({ endedAt: ago(1), why: 'cancelled' })])

    expect((await listed('')).map((job) => job.id)).toEqual(['job'])
    expect(await counted('')).toEqual([
      { gameId: 'game', status: 'done', lastWorkerId: 'w1', jobs: 1 },
    ])
  })

  it('is counted for its machine beside the jobs', async () => {
    await queued('job', ago(1))
    await keep([lentRun(), lentRun({ id: 'r2', endedAt: ago(1), exitCode: 1 })])

    expect(await counted()).toEqual([
      { gameId: 'game', status: 'done', lastWorkerId: 'w1', jobs: 1 },
      { gameId: '_lent', status: 'claimed', lastWorkerId: 'w1', jobs: 1 },
      { gameId: '_lent', status: 'done', lastWorkerId: 'w1', jobs: 1 },
    ])
  })

  it.each([
    ['its state', '&status=claimed', 1],
    ['another state', '&status=done,failed', 0],
    ['its machine', '&worker=w1', 1],
    ['another machine', '&worker=w2', 0],
    ['its project', '&project=_lent', 1],
    ['another project', '&project=game', 0],
    ['a model', '&model=repo', 0],
    ['resolved failures alone', '&resolved=only', 0],
  ])('is found by %s', async (_, filter, found) => {
    await keep([lentRun()])

    expect(await listed(`?lent=include${filter}`)).toHaveLength(found)
    expect(await counted(`?lent=include${filter}`)).toHaveLength(found)
  })

  it('joins the pages of a longer list once', async () => {
    await queued('a', ago(3))
    await queued('b', ago(1))
    await keep([lentRun({ startedAt: ago(2) })])

    const pages = await Promise.all(
      [0, 1, 2].map((offset) => listed(`?lent=include&limit=1&offset=${offset}`)),
    )

    expect(pages.flat().map((job) => job.prompt ?? job.id)).toEqual(['b', NAME, 'a'])
  })
})

describe('what a machine tells of its lent runs', () => {
  it('changes a page as one begins and ends, and not in between', async () => {
    expect(await keep([])).toBe(false)
    expect(await keep([lentRun()])).toBe(true)
    expect(await keep([lentRun()])).toBe(false)
    expect(await keep([lentRun({ endedAt: ago(0), exitCode: 0 })])).toBe(true)
    expect(await keep([])).toBe(false)
    expect(await listed()).toMatchObject([{ status: 'done', lent: { exitCode: 0 } }])
  })

  it('keeps the place of a run that goes on', async () => {
    const run = lentRun()
    await keep([run])
    const [before] = await listed()
    await keep([run], Date.now() + MINUTE)

    expect((await listed())[0]?.updatedAt).toBe(before?.updatedAt)
  })

  it('ends a run that it names no more', async () => {
    await keep([lentRun()])
    await keep([lentRun({ id: 'of another' })], Date.now(), 'w2')

    expect(await keep([lentRun({ id: 'r2' })])).toBe(true)

    const runs = await listed('?lent=include&worker=w1&status=failed')
    expect(runs).toMatchObject([{ lastError: 'The machine stopped before it ended' }])
    expect(await listed('?lent=include&status=claimed')).toHaveLength(2)
  })

  it('counts no run of a machine that fell silent as running, until it speaks again', async () => {
    await keep([lentRun({ startedAt: ago(30) })], Date.now() - SILENT_AFTER_MS - 1000)

    expect(await listed()).toMatchObject([
      { status: 'failed', lastError: 'The machine went silent' },
    ])
    expect(await counted()).toMatchObject([{ status: 'failed' }])

    await keep([lentRun({ startedAt: ago(30) })])
    expect(await listed()).toMatchObject([
      { status: 'claimed', lastError: null, completedAt: null },
    ])
  })

  it('never stands in the future, whatever the clock of its machine says', async () => {
    await keep([lentRun({ startedAt: ago(-600) })])
    const [run] = await listed()

    expect(Date.parse(run?.startedAt ?? '')).toBeLessThanOrEqual(Date.now())
  })

  it('is kept for thirty days', async () => {
    await keep([lentRun({ startedAt: ago(50_000), endedAt: ago(31 * 24 * 60), exitCode: 0 })])
    await keep([lentRun({ id: 'r2' })])

    expect(await listed()).toHaveLength(1)
  })
})
