// Rules: information-architecture.md (Library): a page costs what it shows, however much the team has made. A page
// that read every record overloaded the database for every other caller (DECISIONS.md, 2026-12-22).
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import {
  OWNER_EMAIL,
  type StudioWorker,
  startStudioWorker,
} from '../../../test/worker/studioWorker'
import { LibraryIndex, type LibraryQuery } from './libraryIndex'

const MADE = 1500
const PAGE = 20
/** A page reads a few rows per item it shows and per source, never the tables. */
const MOST_ROWS = 400

let worker: StudioWorker

/** `STUDIO_DB`, counting the rows its reads cost. */
const counted = (db: D1Database) => {
  const cost = { rows: 0 }
  const add = (result: D1Result) => {
    cost.rows += result.meta.rows_read
  }
  const counting: Pick<D1Database, 'prepare' | 'batch'> = {
    prepare: (sql) => db.prepare(sql),
    batch: async <T>(statements: D1PreparedStatement[]) => {
      const results = await db.batch<T>(statements)
      results.forEach(add)
      return results
    },
  }
  return { cost, db: counting }
}

const read = async (query: Partial<LibraryQuery>) => {
  const { cost, db } = counted(worker.env.STUDIO_DB)
  const page = await new LibraryIndex(db).page({
    role: 'member',
    kind: null,
    maker: null,
    words: '',
    after: null,
    limit: PAGE,
    ...query,
  })
  return { page, rows: cost.rows }
}

beforeAll(async () => {
  worker = await startStudioWorker()
  await worker.signIn(OWNER_EMAIL)
  const { STUDIO_DB: db } = worker.env
  // One row per number: a picture with its run, and as many runs that no record of the team claims or that failed.
  const numbers = `WITH RECURSIVE n(i) AS (SELECT 1 UNION ALL SELECT i + 1 FROM n WHERE i < ${MADE})`
  const madeAt = `strftime('%Y-%m-%dT%H:%M:%fZ', '2026-01-01', '+' || i || ' minutes')`
  const runs = (id: string, project: string, status: string) =>
    db.prepare(`INSERT INTO graphicsJobs (id, gameId, kind, status, prompt, resultExt, completedAt, updatedAt)
      ${numbers} SELECT '${id}-' || i, '${project}', 'image', '${status}', 'a run', 'webp', ${madeAt}, ${madeAt} FROM n`)
  await db.batch([
    runs('run', '__prototype__', 'done'),
    runs('idea', 'brainstorm', 'done'),
    runs('app', 'findTheDifferences', 'done'),
    runs('failed', 'findTheDifferences', 'failed'),
    db.prepare(`INSERT INTO studioPlaygroundImages (id, uid, origin, prompt, runId, status, assetKey, createdAt)
      ${numbers} SELECT 'pic-' || i, (SELECT id FROM user LIMIT 1), 'generate', 'a picture', 'run-' || i, 'done',
        '__prototype__/image/run-' || i, ${madeAt} FROM n`),
    db.prepare(`INSERT INTO studioPlaygroundImages (id, uid, origin, prompt, status, assetKey, createdAt)
      VALUES ('quiet-1', 'quiet', 'generate', 'a picture', 'done', '__prototype__/image/quiet-1', '2025-06-01T00:00:00.000Z')`),
  ])
})

afterAll(async () => {
  await worker.dispose()
})

describe('the cost of a library page', () => {
  it('is that of the items it shows, on the first page', async () => {
    const { page, rows } = await read({})
    expect(page.items).toHaveLength(PAGE)
    expect(rows).toBeLessThan(MOST_ROWS)
  })

  it('stays so deep into the library', async () => {
    const madeAt = '2026-01-01T05:00:00.000Z'
    const { page, rows } = await read({ after: { madeAt, id: 'picture.pic-300' } })
    expect(page.items).toHaveLength(PAGE)
    expect(page.items.every(({ item }) => item.madeAt <= madeAt)).toBe(true)
    expect(rows).toBeLessThan(MOST_ROWS)
  })

  it('stays so for a member who made little among much', async () => {
    const { page, rows } = await read({ maker: 'quiet' })
    expect(page.items.map(({ item }) => item.id)).toEqual(['picture.quiet-1'])
    expect(rows).toBeLessThan(MOST_ROWS)
  })

  it('stays so for one kind', async () => {
    const { page, rows } = await read({ kind: 'picture' })
    expect(page.items).toHaveLength(PAGE)
    expect(rows).toBeLessThan(MOST_ROWS)
  })
})
