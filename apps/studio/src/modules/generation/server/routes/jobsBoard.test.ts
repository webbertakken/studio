// Rules: generation-queue.md (The board), worker-pool.md (Lent runs), public-api.md (Private projects).
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest'
import { createGraphicsDatabase } from '../../../../server/db/graphicsClient'
import { decodeJobsBoard, type JobsBoardView } from '../../../../shared/types/jobsBoard'
import { countedDatabase } from '../../../../test/worker/countedDatabase'
import {
  OWNER_EMAIL,
  type StudioWorker,
  startStudioWorker,
} from '../../../../test/worker/studioWorker'
import { keepLentRuns } from '../lending/lentRuns'

let studio: StudioWorker
let owner: string
let member: string

const ago = (minutes: number): string => new Date(Date.now() - minutes * 60_000).toISOString()

const read = (cookie = owner) => studio.request('/api/v1/generation/jobs/board', { cookie })

const board = async (cookie = owner): Promise<JobsBoardView> => {
  const decoded = decodeJobsBoard(await (await read(cookie)).json())
  if (!decoded.ok) throw new Error(JSON.stringify(decoded))
  return decoded.value
}

const made = (id: string, fields: Record<string, string | number | null>) => {
  const row = { id, gameId: 'game', lastWorkerId: 'w1', prompt: `words of ${id}`, ...fields }
  const columns = Object.keys(row)
  return studio.env.STUDIO_DB.prepare(
    `INSERT INTO graphicsJobs (${columns.join(', ')}) VALUES (${columns.map(() => '?').join(', ')})`,
  )
    .bind(...Object.values(row))
    .run()
}

const done = (id: string, began: number, ended: number, fields = {}) =>
  made(id, {
    status: 'done',
    claimedBy: 'w1',
    startedAt: ago(began),
    completedAt: ago(ended),
    updatedAt: ago(ended),
    ...fields,
  })

const waits = (id: string, since: number, fields = {}) =>
  made(id, { status: 'queued', lastWorkerId: null, queuedAt: ago(since), ...fields })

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
  const { STUDIO_DB } = studio.env
  await STUDIO_DB.batch([
    STUDIO_DB.prepare('DELETE FROM lentRun'),
    STUDIO_DB.prepare('DELETE FROM graphicsJobs'),
  ])
})

afterAll(async () => {
  await studio.dispose()
})

describe('the board', () => {
  it('holds every run of the last hour with its machine and its times', async () => {
    await done('long ago', 90, 70)
    await done('reaches in', 80, 50)
    await made('now', { status: 'claimed', claimedBy: 'w2', claimedAt: ago(2), updatedAt: ago(2) })
    await made('broke', { status: 'failed', updatedAt: ago(5), lastError: 'no uv' })

    const { runs } = await board()

    expect(runs.map((run) => [run.id, run.state, run.machineId])).toEqual([
      ['now', 'running', 'w2'],
      ['broke', 'failed', 'w1'],
      ['reaches in', 'done', 'w1'],
    ])
    expect(runs[0]).toMatchObject({ prompt: 'words of now', endedAt: null })
    expect(runs[0]?.startedAt).not.toBeNull()
    expect(runs[1]).toMatchObject({ startedAt: null, lastError: 'no uv' })
    expect(runs[2]?.endedAt).not.toBeNull()
  })

  it('holds a run that began long ago and goes on', async () => {
    await made('slow', {
      status: 'claimed',
      claimedBy: 'w1',
      startedAt: ago(300),
      updatedAt: ago(300),
    })

    expect((await board()).runs).toMatchObject([{ id: 'slow', state: 'running' }])
  })

  it('leaves out what no machine ran', async () => {
    await made('never ran', { status: 'failed', lastWorkerId: null, updatedAt: ago(1) })
    await made('cancelled', { status: 'failed', lastError: 'Cancelled by user', updatedAt: ago(1) })

    expect((await board()).runs).toEqual([])
  })

  it('names the next five that wait, the next one first, and counts them all', async () => {
    for (const minutes of [1, 7, 3, 5, 4, 6, 2]) await waits(`w${minutes}`, minutes)
    await waits('tries again later', 99, { retryAt: ago(-10) })

    const { next, waiting } = await board()

    expect(next.map((job) => job.id)).toEqual(['w7', 'w6', 'w5', 'w4', 'w3'])
    expect(waiting).toBe(8)
  })

  it('clips long words, as it says them on one line', async () => {
    await waits('wordy', 1, { prompt: 'a'.repeat(4000) })

    expect((await board()).next[0]?.prompt).toHaveLength(140)
  })

  it('shows another’s private run as a busy machine, also once it ended', async () => {
    const secret = { gameId: 'brainstorm', maker: 'member:somebody', prompt: 'a secret' }
    await done('p1', 20, 10, secret)
    await waits('p2', 1, secret)

    const { runs, next } = await board()

    expect(runs).toMatchObject([{ isPrivate: true, prompt: null, state: 'done', machineId: 'w1' }])
    expect(next).toMatchObject([{ isPrivate: true, prompt: null }])
    expect(JSON.stringify({ runs, next })).not.toMatch(/secret|"p[12]"/u)
  })
})

describe('a lent run on the board', () => {
  const lend = (overrides = {}, now = Date.now()) =>
    keepLentRuns(
      createGraphicsDatabase(studio.env.STUDIO_DB),
      'w2',
      [
        {
          id: 'r1',
          lentTo: 'Desk',
          name: 'vitest run',
          repository: 'repo',
          startedAt: ago(90),
          endedAt: null,
          exitCode: null,
          why: null,
          ...overrides,
        },
      ],
      now,
    )

  it('has its name for the owner, and none for anybody else', async () => {
    await lend({ endedAt: ago(3), exitCode: 2 })

    expect((await board()).runs).toMatchObject([
      { prompt: 'vitest run', model: 'repo', state: 'done', lent: { to: 'Desk', exitCode: 2 } },
    ])
    const [seen] = (await board(member)).runs
    expect(seen).toMatchObject({
      isPrivate: true,
      prompt: null,
      model: null,
      lent: { to: 'Desk', exitCode: null },
    })
    expect(seen?.id).toMatch(/^private-/u)
  })

  it('runs on over the hour, and ends where its machine fell silent', async () => {
    await lend()
    expect((await board()).runs).toMatchObject([{ state: 'running', endedAt: null }])

    await lend({ id: 'r2' }, Date.now() - 20 * 60_000)
    const silent = (await board()).runs.find((run) => run.id.endsWith('r2'))
    expect(silent).toMatchObject({ state: 'failed', lastError: 'The machine went silent' })
    expect(silent?.endedAt).not.toBeNull()
  })

  it('is gone once it ended over an hour ago', async () => {
    await lend({ endedAt: ago(61), exitCode: 0 })

    expect((await board()).runs).toEqual([])
  })
})

it('reads the last hour and the head of the queue, never the whole queue', async () => {
  const { env } = studio
  await env.STUDIO_DB.prepare(
    `WITH RECURSIVE n(i) AS (SELECT 1 UNION ALL SELECT i + 1 FROM n WHERE i < 3000)
     INSERT INTO graphicsJobs (id, gameId, status, lastWorkerId, updatedAt)
     SELECT 'old-' || i, 'game', 'done', 'w1', '2026-12-01T00:00:00.000Z' FROM n`,
  ).run()
  await done('new', 2, 1)
  const whole = env.STUDIO_DB
  const { cost, db } = countedDatabase(whole)
  Object.assign(env, { STUDIO_DB: db })
  try {
    expect((await board()).runs).toHaveLength(1)
  } finally {
    Object.assign(env, { STUDIO_DB: whole })
  }

  expect(cost.rows).toBeLessThan(100)
})
