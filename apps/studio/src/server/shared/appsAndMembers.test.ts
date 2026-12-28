// Rules: public-api.md (What an app reaches): an app acts for its member where a module opens itself to apps, and
// reads and changes nothing that is the member's alone. Asked on the real worker, on every route there is.
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { sessionScopes } from '../../shared/scopes'
import { connectedApp } from '../../test/worker/connectedApp'
import { OWNER_EMAIL, type StudioWorker, startStudioWorker } from '../../test/worker/studioWorker'
import { createApp } from '../app'

const API = '/api/v1'
const MARK = 'only hers'
const AT = '2026-12-20T10:00:00.000Z'

/** The modules a connected app may act in; every other one is its members' alone. */
const OPEN_TO_APPS = ['generation', 'hosted', 'library', 'music', 'sfx']

type Auth = { readonly cookie?: string; readonly headers?: { readonly authorization: string } }

let worker: StudioWorker
let member: Auth
let app: Auth
/** An app the owner granted nothing: an open module names the scope it lacks, before any route runs. */
let bareApp: Auth

const insert = (table: string, row: Record<string, unknown>) =>
  worker.env.STUDIO_DB.prepare(
    `INSERT INTO ${table} (${Object.keys(row).join(', ')}) VALUES (${Object.keys(row)
      .map(() => '?')
      .join(', ')})`,
  )
    .bind(...Object.values(row))
    .run()

const ask = (method: string, path: string, auth: Auth, body?: unknown) =>
  worker.request(`${API}${path}`, {
    method,
    ...auth,
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  })

const PRIVATE_TABLES = [
  'brainstorms',
  'brainstormQueries',
  'studioPlaygroundImages',
  'studioPlaygroundMeshes',
  'studioPlaygroundSvgs',
  'studioFavourites',
]

/** Every private row, as text. */
const kept = async () =>
  JSON.stringify(
    await Promise.all(
      PRIVATE_TABLES.map(
        async (table) =>
          (await worker.env.STUDIO_DB.prepare(`SELECT * FROM ${table}`).all()).results,
      ),
    ),
  )

beforeAll(async () => {
  const hub = {
    idFromName: () => 'global',
    get: () => ({ fetch: async () => Response.json({ workers: [] }) }),
  } as unknown as DurableObjectNamespace
  worker = await startStudioWorker({ WORKER_CONNECTIONS: hub })
  const owner = { cookie: await worker.signIn(OWNER_EMAIL) }
  await ask('POST', '/invites', owner, { email: 'ada@studio.test', role: 'member' })
  member = { cookie: await worker.signIn('ada@studio.test') }
  const { id: uid } = await (await ask('GET', '/me', member)).json<{ id: string }>()
  app = await connectedApp(worker, {
    id: 'minis',
    memberId: uid,
    scopes: [...sessionScopes('member')],
  })
  bareApp = await connectedApp(worker, { id: 'bare', memberId: uid, scopes: [] })

  await insert('brainstorms', {
    id: 'bs',
    uid,
    title: MARK,
    rootQueryId: 'q',
    focusQueryId: 'q',
    pictureStyle: MARK,
    createdAt: AT,
    updatedAt: AT,
  })
  await insert('brainstormQueries', {
    id: 'q',
    brainstormId: 'bs',
    uid,
    kind: 'root',
    title: MARK,
    text: MARK,
    setIndex: 0,
    position: 0,
    createdAt: AT,
  })
  await insert('studioPlaygroundImages', {
    id: 'image',
    uid,
    origin: 'generate',
    prompt: MARK,
    status: 'failed',
    error: MARK,
    createdAt: AT,
  })
  await insert('studioPlaygroundMeshes', {
    id: 'mesh',
    uid,
    modelId: 'trellis',
    status: 'failed',
    error: MARK,
    pictureKey: 'run-inputs/mesh/init.webp',
    seed: 1,
    createdAt: AT,
  })
  await insert('studioPlaygroundSvgs', {
    id: 'svg',
    uid,
    modelId: 'starvector',
    temperature: 1,
    status: 'failed',
    error: MARK,
    pictureKey: 'run-inputs/svg/init.webp',
    createdAt: AT,
  })
  await worker.env.STUDIO_ASSETS.put('run-inputs/mesh/init.webp', MARK)
  await insert('studioFavourites', { uid, assetPath: MARK, createdAt: AT })
})

afterAll(() => worker.dispose())

const HERS = [
  '/brainstorm/brainstorms',
  '/brainstorm/brainstorms/bs',
  '/brainstorm/queries/q',
  '/playground/images',
  '/playground/images?newest=1',
  '/playground/images/image',
  '/playground/meshes',
  '/playground/meshes/mesh/picture',
  '/playground/svgs',
  '/playground/svgs/svg',
  '/generation/favourites',
  '/music/favourites',
  '/sfx/favourites',
]

describe('what a member keeps to themselves', () => {
  it.each(HERS)('%s answers her, and refuses her app', async (path) => {
    const own = await ask('GET', path, member)
    expect(own.status).toBe(200)
    expect(await own.text()).toContain(MARK)

    const asked = await ask('GET', path, app)
    expect(asked.status).toBe(403)
    expect(await asked.json()).toEqual({
      error: 'A connected app may not do this for a member',
      code: 'members_only',
    })
  })

  it('is changed by no app', async () => {
    const before = await kept()

    const answers = await Promise.all([
      ask('POST', '/brainstorm/brainstorms', app, { text: 'an app was here' }),
      ask('PATCH', '/brainstorm/brainstorms/bs', app, { title: 'an app was here' }),
      ask('DELETE', '/brainstorm/brainstorms/bs', app),
      ask('POST', '/playground/images/generate', app, { prompt: 'an app was here' }),
      ...['generation', 'music', 'sfx'].flatMap((module) => [
        ask('POST', `/${module}/favourites`, app, { assetPath: 'an app was here' }),
        ask('DELETE', `/${module}/favourites`, app, { assetPath: MARK }),
      ]),
    ])

    expect(answers.map((answer) => answer.status)).toEqual(answers.map(() => 403))
    expect(await kept()).toBe(before)
  })
})

describe('a module', () => {
  /** The routes of every module that ask who is calling, as `[method, path]`. */
  const guardedRoutes = async (): Promise<ReadonlyArray<readonly [string, string]>> => {
    const routes = createApp().routes.filter(
      ({ method, path }) => method !== 'ALL' && !path.endsWith('/realtime'),
    )
    const modules = new Set(
      routes.flatMap(({ path }) => /^\/api\/v1\/([^/]+)\/health$/.exec(path)?.[1] ?? []),
    )
    const named = routes.flatMap(({ method, path }) => {
      const [, module, rest] = /^\/api\/v1\/([^/]+)(\/.+)$/.exec(path) ?? []
      return module && rest && modules.has(module)
        ? [[method, `/${module}${rest.replace(/:(\w+)(\{[^}]*\})?/g, 'x')}`] as const]
        : []
    })
    const refusals = await Promise.all(
      named.map(async ([method, path]) => (await ask(method, path, {})).text()),
    )
    return named.filter((_, at) => refusals[at]?.includes('"signed_out"'))
  }

  it('is closed to apps on every route, unless it says that it is open', async () => {
    const routes = (await guardedRoutes()).filter(([, path]) => !path.endsWith('/auth/check'))
    const answers = await Promise.all(
      routes.map(async ([method, path]) => {
        const { code } = await (await ask(method, path, bareApp)).json<{ code: string }>()
        return { module: path.split('/')[1] ?? '', code }
      }),
    )
    const modulesAnswering = (code: string) =>
      [
        ...new Set(answers.filter((each) => each.code === code).map(({ module }) => module)),
      ].toSorted()

    expect(modulesAnswering('scope_missing')).toEqual(OPEN_TO_APPS)
    expect(modulesAnswering('members_only')).toEqual(['agents', 'brainstorm', 'playground'])
    expect(new Set(answers.map(({ code }) => code))).toEqual(
      new Set(['scope_missing', 'members_only']),
    )
  })
})

describe('what the apps use', () => {
  it.each([
    ['GET', '/me'],
    ['GET', '/generation/workers'],
    ['GET', '/generation/jobs/all'],
    ['GET', '/generation/models?kind=image'],
    ['GET', '/generation/model-roles'],
    ['GET', '/generation/model-roles/projects/poker'],
    ['GET', '/generation/runs/never-started?route=hosted'],
    ['GET', '/library/items'],
  ])('%s %s answers them', async (method, path) => {
    expect((await ask(method, path, app)).status).toBe(200)
  })

  it('queues a job, reads it, starts a run and picks a project’s model', async () => {
    const queued = await ask('POST', '/generation/jobs/create', app, {
      projectId: 'poker',
      model: 'z-image-turbo-q4_k_m.gguf',
      task: { kind: 'image', prompt: 'a lighthouse' },
    })
    expect(queued.status).toBe(201)
    const { id } = await queued.json<{ id: string }>()
    expect((await ask('GET', `/generation/jobs/${id}`, app)).status).toBe(200)

    const form = new FormData()
    form.set('run', JSON.stringify({ role: 'generate', project: 'poker', prompt: 'a lighthouse' }))
    const run = await worker.request(`${API}/generation/runs`, {
      method: 'POST',
      ...app,
      body: form,
    })
    expect(run.status).toBe(201)

    const picked = await ask('PUT', '/generation/model-roles/projects/poker/generate', app, {
      modelId: null,
      reason: null,
    })
    expect(picked.status).toBe(200)
  })
})
