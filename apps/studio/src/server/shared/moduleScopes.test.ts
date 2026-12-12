// Rules: public-api.md (Shape: every route names its scope); connected-apps.md (Session handoff).
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'
import { MANIFEST_PATH } from '../../modules/apps/server/manifest'
import { OWNER_EMAIL, type StudioWorker, startStudioWorker } from '../../test/worker/studioWorker'

const realFetch = globalThis.fetch

let studio: StudioWorker
let owner: string

/** A token for an app approved with `scopes`, handed to the owner's session. */
const appToken = async (id: string, scopes: ReadonlyArray<string>) => {
  const origin = `https://${id}.example`
  vi.stubGlobal('fetch', async (input: RequestInfo | URL, init?: RequestInit) =>
    (input instanceof Request ? input.url : input.toString()) === `${origin}${MANIFEST_PATH}`
      ? Response.json({
          manifestVersion: 1,
          id,
          name: id,
          origin,
          icon: `${origin}/i.svg`,
          entries: [{ id: 'home', label: 'Home', path: '/' }],
          scopes,
          destinations: [],
        })
      : realFetch(input, init),
  )
  const call = (path: string) =>
    studio.request(`/api/v1${path}`, {
      method: 'POST',
      cookie: owner,
      ...(path === '/apps' ? { body: JSON.stringify({ origin }) } : {}),
    })
  await call('/apps')
  await call(`/apps/${id}/approve`)
  const { token } = await (await call(`/apps/${id}/token`)).json<{ token: string }>()
  vi.unstubAllGlobals()
  return token
}

const as = (token: string, method: string, path: string, body?: unknown) =>
  studio.request(path, {
    method,
    headers: { authorization: `Bearer ${token}` },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  })

beforeAll(async () => {
  studio = await startStudioWorker()
  owner = await studio.signIn(OWNER_EMAIL)
})

afterAll(async () => {
  await studio.dispose()
})

describe('module routes under an app token', () => {
  it('reads jobs with jobs:read and refuses a run without jobs:run, naming the scope', async () => {
    const token = await appToken('reader', ['jobs:read'])
    expect((await as(token, 'GET', '/api/v1/generation/jobs/all')).status).toBe(200)
    const run = await as(token, 'POST', '/api/v1/generation/jobs/create', {
      model: 'z-image-turbo-q4_k_m.gguf',
      task: { kind: 'image', prompt: 'x' },
    })
    expect(run.status).toBe(403)
    expect(await run.json()).toMatchObject({ code: 'scope_missing', scope: 'jobs:run' })
  })

  it('runs a job with jobs:run', async () => {
    const token = await appToken('runner', ['jobs:read', 'jobs:run'])
    const run = await as(token, 'POST', '/api/v1/generation/jobs/create', {
      model: 'z-image-turbo-q4_k_m.gguf',
      task: { kind: 'image', prompt: 'x' },
    })
    expect(run.status).toBe(201)
  })

  it('never lets an app manage agent access', async () => {
    const token = await appToken('meddler', ['jobs:read', 'jobs:run', 'team:read'])
    expect((await as(token, 'GET', '/api/v1/agents/tokens')).status).toBe(403)
  })

  it('leaves members and agents as they were', async () => {
    const response = await studio.request('/api/v1/generation/jobs/all', { cookie: owner })
    expect(response.status).toBe(200)
  })
})
