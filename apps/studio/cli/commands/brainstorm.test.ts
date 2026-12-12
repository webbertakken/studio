/**
 * `yarn studio brainstorm ...` (docs/specs/015-studio/brainstorming.md; agent-access.md, Commands).
 */
import { mkdtemp, readdir } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it, vi } from 'vitest'
import type * as Limits from '../../src/shared/brainstorm/limits'
import type { BrainstormPicture, QueryView } from '../../src/shared/types/brainstorm'
import { parseArgs } from '../args'
import { StudioClient, TokenFile } from '../client/index'
import { findCommand, type CommandContext } from '../registry'
import { brainstormCommands } from './brainstorm'
import type * as Shared from './brainstormShared'

vi.mock('../../src/shared/brainstorm/limits', async (importOriginal) => ({
  ...(await importOriginal<typeof Limits>()),
  VIEW_POLL_MS: 1,
}))

// No unit test waits on the wall clock (unit-tests.md#speed): `--wait` reads the pictures at once.
vi.mock('./brainstormShared', async (importOriginal) => ({
  ...(await importOriginal<typeof Shared>()),
  PICTURE_READ_MS: 1,
}))

const BRAINSTORM_ID = '6f1c2d3e-0000-4000-8000-000000000001'
const idle = { state: 'idle', error: null }
const done = { state: 'done', error: null }

const picture = (id: string, state: BrainstormPicture['state']): BrainstormPicture => ({
  id,
  queryId: 'q1',
  slot: 'wide',
  position: 0,
  direction: 'Night market',
  prompt: 'A night market',
  state,
  error: null,
  imagePath: state === 'done' ? `/api/v1/brainstorm/pictures/${id}/image` : null,
  saved: false,
  queuedAt: '2026-11-15T12:00:00.000Z',
})

const query = (parts: Record<string, typeof idle>) => ({
  id: 'q1',
  brainstormId: BRAINSTORM_ID,
  parentId: null,
  kind: 'root',
  title: 'A lively high street',
  text: 'How can a small town make its high street lively again?',
  setIndex: 0,
  position: 0,
  parts: { directions: idle, wide: idle, deep: idle, ideas: idle, gallery: idle, ...parts },
})

/** A studio whose root query is expanded as the routes are asked, its picture landing on the second read. */
const studio = () => {
  const posts: Array<{ path: string; body: unknown }> = []
  let written = false
  let reads = 0
  let takes = 0
  /** A Gallery take, landed once the takes' states were read twice. */
  const take = (position: number): BrainstormPicture => ({
    ...picture(`g${position}`, reads > 1 ? 'done' : 'queued'),
    slot: 'gallery',
    position,
    direction: `Angle ${Math.floor(position / 2) + 1}`,
  })
  const gallery = () => Array.from({ length: takes }, (_, position) => take(position))
  const view = (): QueryView =>
    ({
      query: query(written ? { directions: done, wide: done, deep: done } : {}),
      trail: [{ id: 'q1', title: 'A lively high street' }],
      directions: written
        ? [
            {
              ...query({}),
              id: 'd1',
              parentId: 'q1',
              kind: 'broaden',
              title: 'The whole town',
              ideas: [],
            },
          ]
        : [],
      typed: [],
      pictures: written ? [picture('p1', reads > 1 ? 'done' : 'queued')] : [],
      gallery: gallery(),
    }) as QueryView
  const json = (value: unknown, status = 200) => Response.json(value, { status })
  const API = '/api/v1/brainstorm'
  const routes: Record<string, (body: unknown) => Response> = {
    [`POST ${API}/warm`]: () => json({ queued: 2 }, 202),
    [`POST ${API}/brainstorms`]: () =>
      json(
        {
          brainstorm: {
            id: BRAINSTORM_ID,
            title: 'A lively high street',
            rootQueryId: 'q1',
            focusQueryId: 'q1',
            pictureStyle: 'sketch',
            pictureModelId: null,
            galleryAngles: 16,
            queryCount: 1,
            pins: [],
            saved: [],
          },
        },
        201,
      ),
    [`GET ${API}/brainstorms`]: () =>
      json({ brainstorms: [{ id: BRAINSTORM_ID, title: 'A lively high street', updatedAt: 'x' }] }),
    [`POST ${API}/brainstorms/${BRAINSTORM_ID}/focus`]: () => json({ superseded: 0 }),
    [`GET ${API}/queries/q1`]: () => json({ view: view() }),
    [`POST ${API}/queries/q1/directions`]: () => {
      written = true
      return json({
        state: 'done',
        directions: view().directions.map(({ ideas: _ideas, ...direction }) => direction),
      })
    },
    [`POST ${API}/queries/q1/pictures`]: (body) => {
      written = true
      const lens: unknown = Reflect.get(Object(body), 'lens')
      return json({ state: 'done', pictures: view().pictures.filter((each) => each.slot === lens) })
    },
    [`POST ${API}/queries/d1/ideas`]: () => json({ state: 'done', ideas: [] }),
    [`POST ${API}/queries/q1/angles`]: () => {
      takes += 16
      return json({ state: 'done', pictures: gallery() })
    },
    [`GET ${API}/queries/q1/pictures`]: () => {
      reads += 1
      return json({
        pictures: [
          {
            id: 'p1',
            state: reads > 1 ? 'done' : 'running',
            error: null,
            imagePath: reads > 1 ? `${API}/pictures/p1/image` : null,
          },
          ...gallery().map(({ id, state, error, imagePath }) => ({ id, state, error, imagePath })),
        ],
      })
    },
    [`DELETE ${API}/brainstorms/${BRAINSTORM_ID}`]: () => json({ ok: true }),
  }
  const fetchImpl: typeof fetch = async (url, init) => {
    const path = new URL(url instanceof Request ? url.url : url).pathname
    const method = init?.method ?? 'GET'
    const body: unknown = typeof init?.body === 'string' ? JSON.parse(init.body) : null
    if (method === 'POST') posts.push({ path, body })
    if (/^\/api\/v1\/brainstorm\/pictures\/[^/]+\/image$/.test(path))
      return new Response(new Uint8Array([1, 2, 3]))
    const route = routes[`${method} ${path}`]
    return route ? route(body) : json({ error: 'not found' }, 404)
  }
  return { posts, fetchImpl }
}

const run = async (argv: ReadonlyArray<string>, fetchImpl: typeof fetch) => {
  const args = parseArgs(argv)
  const found = findCommand(brainstormCommands, args.positionals)
  if (found === null) throw new Error(`no command ${argv.join(' ')}`)
  const said: string[] = []
  const context: CommandContext = {
    args,
    operands: found.operands,
    studio: 'https://studio.test',
    client: () => new StudioClient('https://studio.test', { get: async () => 'token' }, fetchImpl),
    tokenFile: new TokenFile(),
    fetchImpl,
    say: (line) => said.push(line),
    openBrowser: async () => false,
  }
  return { ...(await found.command.run(context)), said }
}

describe('brainstorm start', () => {
  it('starts a brainstorm, expands it in the page’s order and waits for its pictures', async () => {
    const { posts, fetchImpl } = studio()
    const result = await run(
      [
        'brainstorm',
        'start',
        'How can a small town make its high street lively again?',
        '--style',
        'sketch',
        '--wait',
        '30',
      ],
      fetchImpl,
    )
    expect(posts[0]).toEqual({
      path: '/api/v1/brainstorm/brainstorms',
      body: {
        query: 'How can a small town make its high street lively again?',
        pictureStyle: 'sketch',
      },
    })
    expect(posts.map((post) => post.path)).toContain('/api/v1/brainstorm/queries/d1/ideas')
    expect(result.lines).toContain(
      'direction d1  broaden   The whole town: How can a small town make its high street lively again?',
    )
    expect(result.lines.find((line) => line.startsWith('pictures'))).toBe(
      'pictures  1 done, 0 in flight, 0 failed, 0 set aside',
    )
    expect(result.lines.at(-1)).toMatch(
      /^timing {4}directions \d+(\.\d)?s, first picture \d+(\.\d)?s, twelve pictures -, all pictures \d+(\.\d)?s$/,
    )
  })

  it('refuses an unknown style before sending anything', async () => {
    const { posts, fetchImpl } = studio()
    await expect(
      run(['brainstorm', 'start', 'A query', '--style', 'oil'], fetchImpl),
    ).rejects.toThrow(/style is one of/)
    expect(posts).toEqual([])
  })

  it('needs a query', async () => {
    await expect(run(['brainstorm', 'start'], studio().fetchImpl)).rejects.toThrow(
      /a query is needed/,
    )
  })
})

describe('brainstorm list, show, pictures and delete', () => {
  it('lists brainstorms with short ids and shows one by a prefix', async () => {
    const { fetchImpl } = studio()
    expect((await run(['brainstorm', 'list'], fetchImpl)).lines).toEqual([
      '6f1c2d3e  x  A lively high street',
    ])
    await expect(run(['brainstorm', 'show', '6f'], fetchImpl)).rejects.toThrow(/too short/)
  })

  it('saves a query’s finished pictures', async () => {
    const { fetchImpl } = studio()
    await run(['brainstorm', 'start', 'A lively high street', '--wait', '30'], fetchImpl)
    const out = await mkdtemp(join(tmpdir(), 'brainstorm-'))
    const result = await run(['brainstorm', 'pictures', 'q1', '--out', out], fetchImpl)
    expect(await readdir(out)).toEqual(['wide-0-p1.webp'])
    expect(result.lines).toEqual([`saved   ${join(out, 'wide-0-p1.webp')}`])
  })

  it('deletes a brainstorm, or only says so with --dry-run', async () => {
    const { fetchImpl } = studio()
    expect((await run(['brainstorm', 'delete', '6f1c', '--dry-run'], fetchImpl)).lines).toEqual([
      '- brainstorm 6f1c2d3e (dry run: nothing sent)',
    ])
    expect((await run(['brainstorm', 'delete', '6f1c'], fetchImpl)).lines).toEqual([
      '- brainstorm 6f1c2d3e',
    ])
  })
})

describe('brainstorm warm (brainstorming.md, Speed: Warm on arrival)', () => {
  it('asks the workers to load the picture model and says how many warm-ups were queued', async () => {
    const { fetchImpl } = studio()
    const result = await run(['brainstorm', 'warm'], fetchImpl)
    expect(result.lines).toEqual(['warm-up: 2 jobs queued'])
    expect(result.json).toEqual({ queued: 2 })
  })
})

describe('brainstorm gallery (brainstorming.md, Gallery view)', () => {
  it('fills a query’s Gallery to the angles asked and waits for its takes', async () => {
    const { posts, fetchImpl } = studio()
    const result = await run(
      ['brainstorm', 'gallery', 'q1', '--angles', '16', '--wait', '30'],
      fetchImpl,
    )
    expect(posts.filter((post) => post.path.endsWith('/angles'))).toEqual([
      { path: '/api/v1/brainstorm/queries/q1/angles', body: { angles: 16 } },
      { path: '/api/v1/brainstorm/queries/q1/angles', body: { angles: 16 } },
    ])
    expect(posts[0]?.path).toBe(`/api/v1/brainstorm/brainstorms/${BRAINSTORM_ID}/focus`)
    expect(result.lines[0]).toBe('angle 1   Angle 1  2 done')
    expect(result.lines).toHaveLength(16 + 1)
    expect(result.lines.at(-1)).toMatch(/^timing {4}first take \d+(\.\d)?s, all takes \d+(\.\d)?s$/)
  })

  it('refuses an angle count the slider does not offer, sending nothing', async () => {
    const { posts, fetchImpl } = studio()
    await expect(run(['brainstorm', 'gallery', 'q1', '--angles', '20'], fetchImpl)).rejects.toThrow(
      /16, 24 or 32/,
    )
    expect(posts).toEqual([])
  })

  it('saves the Gallery’s takes with the other pictures', async () => {
    const { fetchImpl } = studio()
    await run(['brainstorm', 'gallery', 'q1', '--angles', '16', '--wait', '30'], fetchImpl)
    const out = await mkdtemp(join(tmpdir(), 'gallery-'))
    await run(['brainstorm', 'pictures', 'q1', '--out', out], fetchImpl)
    expect((await readdir(out)).filter((file) => file.startsWith('gallery-'))).toHaveLength(32)
  })
})
