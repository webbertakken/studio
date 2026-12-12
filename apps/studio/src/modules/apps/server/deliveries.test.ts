// Rules: connected-apps.md (Destinations).
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { authSecret } from '../../../server/auth/authServer'
import { database } from '../../../server/db/database'
import {
  OWNER_EMAIL,
  type StudioWorker,
  startStudioWorker,
} from '../../../test/worker/studioWorker'
import { signatureOf } from './appSignature'
import { attemptDueDeliveries, RETRY_DELAYS_MS } from './deliveries'
import { MANIFEST_PATH } from './manifest'

const ORIGIN = 'https://studio-app.minis.gg'
const ENDPOINT = `${ORIGIN}/in`
const ASSET = 'minis-ftd/image/job-1'
const realFetch = globalThis.fetch

type Received = { readonly headers: Headers; readonly body: string }

let studio: StudioWorker
let owner: string
let secret: string
let received: Received[]
let answer: () => Response

beforeAll(async () => {
  vi.stubGlobal('fetch', async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = input instanceof Request ? input.url : input.toString()
    if (url === `${ORIGIN}${MANIFEST_PATH}`)
      return Response.json({
        manifestVersion: 1,
        id: 'minis',
        name: 'Minis',
        origin: ORIGIN,
        icon: `${ORIGIN}/i.svg`,
        entries: [{ id: 'home', label: 'Home', path: '/' }],
        scopes: ['assets:read'],
        destinations: [{ id: 'games', label: 'Minis games', kinds: ['image'], endpoint: ENDPOINT }],
      })
    if (url === ENDPOINT) {
      received.push({
        headers: new Headers(init?.headers),
        body: typeof init?.body === 'string' ? init.body : '',
      })
      return answer()
    }
    return realFetch(input, init)
  })
  studio = await startStudioWorker()
  owner = await studio.signIn(OWNER_EMAIL)
  await studio.request('/api/v1/apps', {
    method: 'POST',
    cookie: owner,
    body: JSON.stringify({ origin: ORIGIN }),
  })
  const approved = await studio.request('/api/v1/apps/minis/approve', {
    method: 'POST',
    cookie: owner,
  })
  secret = (await approved.json<{ secret: string }>()).secret
  await studio.env.STUDIO_ASSETS.put(`${ASSET}/latest.png`, new Uint8Array([1, 2, 3]), {
    httpMetadata: { contentType: 'image/png' },
  })
})

beforeEach(() => {
  received = []
  answer = () => new Response('ok')
})

afterAll(async () => {
  await studio.dispose()
  vi.unstubAllGlobals()
})

const send = (body: unknown, destination = 'games') =>
  studio.request(`/api/v1/apps/minis/destinations/${destination}/deliveries`, {
    method: 'POST',
    cookie: owner,
    body: JSON.stringify(body),
  })

type View = {
  id: string
  status: string
  attempts: number
  lastError: string | null
  nextAttemptAt: string | null
}

describe('asset deliveries', () => {
  it('posts the asset, signed with the app secret and keyed by the delivery', async () => {
    const response = await send({ asset: ASSET })
    expect(response.status).toBe(201)
    const delivery = await response.json<View>()
    expect(delivery).toMatchObject({ status: 'delivered', attempts: 1, lastError: null })
    const [sent] = received
    if (!sent) throw new Error('nothing was sent')
    expect(sent.headers.get('idempotency-key')).toBe(delivery.id)
    const signature = sent.headers.get('studio-signature') ?? ''
    const seconds = Number(/t=(\d+)/.exec(signature)?.[1])
    expect(signature).toBe(await signatureOf(secret, sent.body, new Date(seconds * 1000)))
    expect(JSON.parse(sent.body)).toMatchObject({
      deliveryId: delivery.id,
      asset: {
        key: ASSET,
        project: 'minis-ftd',
        kind: 'image',
        url: `${studio.env.STUDIO_ORIGIN ?? ''}/api/v1/generation/assets/${ASSET}/latest.png`,
        contentType: 'image/png',
        bytes: 3,
      },
      versions: [],
    })
    const listed = await studio.request(`/api/v1/deliveries?asset=${ASSET}`, { cookie: owner })
    const { items } = await listed.json<{ items: View[] }>()
    expect(items.map((item) => item.id)).toContain(delivery.id)
  })

  it('refuses what the destination does not take, an unknown destination and a missing asset', async () => {
    expect((await send({ asset: 'minis-ftd/sound/job-1' })).status).toBe(400)
    expect((await send({ asset: ASSET }, 'nowhere')).status).toBe(404)
    expect((await send({ asset: 'minis-ftd/image/none' })).status).toBe(404)
    expect((await send({ asset: '../etc' })).status).toBe(400)
    expect(received).toEqual([])
  })

  it('fails at once with the app reason when the app refuses it', async () => {
    answer = () => new Response('unknown asset kind', { status: 422 })
    const delivery = await (await send({ asset: ASSET })).json<View>()
    expect(delivery).toMatchObject({
      status: 'failed',
      attempts: 1,
      lastError: '422: unknown asset kind',
    })
  })

  it('retries with backoff while the app is down, then fails; send again starts over', async () => {
    answer = () => new Response('down', { status: 503 })
    const first = await (await send({ asset: ASSET })).json<View>()
    expect(first).toMatchObject({ status: 'pending', attempts: 1 })
    expect(Date.parse(first.nextAttemptAt ?? '') - Date.now()).toBeGreaterThan(
      RETRY_DELAYS_MS[0]! - 5_000,
    )

    let clock = Date.now()
    const world = {
      db: database(studio.env.STUDIO_DB),
      bucket: studio.env.STUDIO_ASSETS,
      studioOrigin: 'https://studio.test',
      rootSecret: authSecret(studio.env),
      fetcher: fetch,
      now: () => new Date(clock),
    }
    expect(await attemptDueDeliveries(world)).toBe(0)
    for (const delay of RETRY_DELAYS_MS) {
      clock += delay
      await attemptDueDeliveries(world)
    }
    const listed = await studio.request(`/api/v1/deliveries?asset=${ASSET}`, { cookie: owner })
    const settled = (await listed.json<{ items: View[] }>()).items.find(
      (item) => item.id === first.id,
    )
    expect(settled).toMatchObject({ status: 'failed', attempts: 6, lastError: '503: down' })

    answer = () => new Response('ok')
    const again = await studio.request(`/api/v1/deliveries/${first.id}/send-again`, {
      method: 'POST',
      cookie: owner,
    })
    expect(await again.json()).toMatchObject({ status: 'delivered', attempts: 1 })
  })
})
