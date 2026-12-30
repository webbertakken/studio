// The bindings a test keeps in memory, side by side with the real ones: each case is asked of both, and both answer alike.
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import type { StudioEnv } from '../../server/env'
import { startMemoryStudio, startStudioWorker, type StudioWorker } from './studioWorker'

let studios: readonly StudioWorker[]

beforeAll(async () => {
  studios = await Promise.all([startStudioWorker(), startMemoryStudio()])
  for (const { env } of studios)
    await env.STUDIO_DB.batch([
      env.STUDIO_DB.prepare('CREATE TABLE boat (id TEXT PRIMARY KEY, lamps INTEGER NOT NULL)'),
      env.STUDIO_DB.prepare('CREATE TABLE rope (boat TEXT REFERENCES boat (id), length REAL)'),
    ])
})
afterAll(() => Promise.all(studios.map((studio) => studio.dispose())))

/** What both answer: the same, a refusal with its kind too. */
const both = async (ask: (env: StudioEnv) => Promise<unknown>): Promise<unknown> => {
  const [real, memory] = await Promise.all(
    studios.map(async ({ env }) => {
      try {
        return { answer: await ask(env) }
      } catch (error) {
        const { message } = error instanceof Error ? error : new Error(String(error))
        const kind =
          /too many SQL variables|UNIQUE|FOREIGN KEY|NOT NULL|no such table|D1_TYPE_ERROR|D1_COLUMN_NOTFOUND/
        return { refused: kind.exec(message)?.[0] ?? message }
      }
    }),
  )
  expect(memory).toEqual(real)
  return real
}
const db = (work: (db: D1Database) => Promise<unknown>) => both(({ STUDIO_DB }) => work(STUDIO_DB))
const boats = (d1: D1Database) => d1.prepare('SELECT id, lamps FROM boat ORDER BY id')

describe('the database in memory', () => {
  it('writes, tells how much it changed, and reads it in every way', async () => {
    expect(
      await db(async (d1) => {
        const { meta, success } = await d1
          .prepare('INSERT INTO boat VALUES (?, ?), (?, ?)')
          .bind('gull', 2, 'tern', true)
          .run()
        return { success, changes: meta.changes }
      }),
    ).toEqual({ answer: { success: true, changes: 2 } })
    expect(await db(async (d1) => (await boats(d1).all()).results)).toEqual({
      answer: [
        { id: 'gull', lamps: 2 },
        { id: 'tern', lamps: 1 },
      ],
    })
    await db((d1) => boats(d1).raw())
    await db((d1) => boats(d1).raw({ columnNames: true }))
    await db((d1) => boats(d1).first())
    await db((d1) => boats(d1).first('lamps'))
    await db((d1) => boats(d1).first('sails'))
    await db((d1) => d1.prepare('SELECT id FROM boat WHERE id = ?').bind('none').first())
    await db(async (d1) => (await boats(d1).all()).meta.changes)
  })

  it('answers what a change returns, and numbers as they are kept', async () => {
    await db(async (d1) => {
      const { results, meta } = await d1
        .prepare('UPDATE boat SET lamps = lamps + ? WHERE id = ? RETURNING id, lamps')
        .bind(1.5, 'gull')
        .all()
      return { results, changes: meta.changes }
    })
    await db((d1) =>
      d1
        .prepare(
          `SELECT value ->> 0 AS id, ?2 || '' AS text, typeof(?2) AS kind FROM json_each(?1)`,
        )
        .bind('[["a"],["b"]]', 3)
        .raw(),
    )
    await db((d1) => d1.prepare('SELECT ? AS none, ? AS half').bind(null, 0.5).first())
  })

  it('does a batch whole or not at all', async () => {
    await db(async (d1) => {
      const done = await d1.batch([
        d1.prepare('INSERT INTO boat VALUES (?, 0)').bind('skua'),
        boats(d1),
      ])
      return done.map(({ results, meta }) => ({ results, changes: meta.changes }))
    })
    expect(
      await db((d1) =>
        d1.batch([
          d1.prepare('DELETE FROM boat'),
          d1.prepare('INSERT INTO boat VALUES (?, 1), (?, 1)').bind('auk', 'auk'),
        ]),
      ),
    ).toEqual({ refused: 'UNIQUE' })
    await db(async (d1) => (await boats(d1).all()).results)
  })

  it.each<[string, (d1: D1Database) => Promise<unknown>, string]>([
    ['a table that is not there', (d1) => d1.prepare('SELECT * FROM ship').all(), 'no such table'],
    [
      'nothing where there must be something',
      (d1) => d1.prepare('INSERT INTO boat (id) VALUES (1)').run(),
      'NOT NULL',
    ],
    [
      'a rope of no boat',
      (d1) => d1.prepare(`INSERT INTO rope VALUES ('ark', 1)`).run(),
      'FOREIGN KEY',
    ],
    [
      'a value that is not defined',
      (d1) => d1.prepare('SELECT ?').bind(undefined).all(),
      'D1_TYPE_ERROR',
    ],
  ])('refuses %s', async (_, ask, refused) => {
    expect(await db(ask)).toEqual({ refused })
  })
})

describe('what the live D1 refuses and the local one lets through', () => {
  it('is more than a hundred values, which the one in memory refuses too', async () => {
    const values = Array.from({ length: 101 }, () => 1)
    const asked = studios[1]?.env.STUDIO_DB.prepare(`SELECT ${values.map(() => '?').join()}`)

    await expect(asked?.bind(...values).all()).rejects.toThrow('too many SQL variables')
  })

  it('is a second statement behind the first', async () => {
    const asked = studios[1]?.env.STUDIO_DB.prepare('SELECT 1; SELECT 2')

    await expect(asked?.all()).rejects.toThrow('one statement at a time')
  })
})

describe('the bucket in memory', () => {
  const bucket = (work: (r2: R2Bucket) => Promise<unknown>) =>
    both(({ STUDIO_ASSETS }) => work(STUDIO_ASSETS))
  const listed = ({ objects, truncated }: R2Objects) => ({
    truncated,
    objects: objects.map(({ key, size, etag }) => ({ key, size, etag })),
  })

  it('keeps a file with its type, and reads it whole, in part and by its head', async () => {
    await bucket(async (r2) => {
      const put = await r2.put('night/knock.wav', new TextEncoder().encode('a knock'), {
        httpMetadata: { contentType: 'audio/wav' },
      })
      return { key: put.key, size: put.size, etag: put.etag }
    })
    await bucket(async (r2) => {
      const got = await r2.get('night/knock.wav')
      return [await got?.text(), got?.httpMetadata, got?.httpEtag]
    })
    expect(
      await bucket(async (r2) =>
        (await r2.get('night/knock.wav', { range: { offset: 2, length: 3 } }))?.text(),
      ),
    ).toEqual({ answer: 'kno' })
    await bucket(async (r2) => (await r2.head('night/knock.wav'))?.size)
    await bucket(async (r2) => [await r2.get('none'), await r2.head('none')])
  })

  it('lists by how a name begins, page after page, and forgets what is deleted', async () => {
    await bucket(async (r2) => {
      for (const key of ['day/b', 'day/a', 'day/c']) await r2.put(key, key)
      const first = await r2.list({ prefix: 'day/', limit: 2 })
      const next = first.truncated ? await r2.list({ prefix: 'day/', cursor: first.cursor }) : first
      return [listed(first), listed(next)]
    })
    await bucket(async (r2) => {
      await r2.delete(['day/a', 'day/b'])
      await r2.delete('day/none')
      return listed(await r2.list({ prefix: 'day/' }))
    })
  })
})
