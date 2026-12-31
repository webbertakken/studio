// Rules: information-architecture.md (Review); public-api.md (Review).
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import {
  OWNER_EMAIL,
  type StudioWorker,
  startStudioWorker,
} from '../../../test/worker/studioWorker'

let studio: StudioWorker
let owner: string

const call = (method: string, path: string, body?: unknown) =>
  studio.request(`/api/v1${path}`, {
    method,
    cookie: owner,
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  })

beforeAll(async () => {
  studio = await startStudioWorker()
  owner = await studio.signIn(OWNER_EMAIL)
  for (const name of ['job-1', 'job-2'])
    await studio.env.STUDIO_ASSETS.put(`adhoc/image/${name}/latest.webp`, new Uint8Array([1]), {
      httpMetadata: { contentType: 'image/webp' },
    })
})

afterAll(async () => {
  await studio.dispose()
})

describe('review', () => {
  it('refuses an asset that does not exist', async () => {
    const response = await call('POST', '/review/items', { asset: 'adhoc/image/nope', title: 'x' })
    expect(response.status).toBe(404)
  })

  it('queues sent work by project, once per asset, and hands it out oldest first', async () => {
    await studio.env.STUDIO_DB.prepare("UPDATE user SET name = ''").run()
    const first = await call('POST', '/review/items', {
      asset: 'adhoc/image/job-1',
      title: 'A fox',
    })
    expect(first.status).toBe(201)
    const item = await first.json<{ id: string; url: string; sentBy: { name: string } }>()
    expect(item.url).toBe('/api/v1/generation/assets/adhoc/image/job-1/latest.webp')
    expect(item.sentBy.name).toBe('owner')
    const again = await call('POST', '/review/items', {
      asset: 'adhoc/image/job-1',
      title: 'A fox',
    })
    expect((await again.json<{ id: string }>()).id).toBe(item.id)
    await call('POST', '/review/items', { asset: 'adhoc/image/job-2', title: 'A hen' })

    const queues = await (await call('GET', '/review/queues')).json<{ items: unknown[] }>()
    expect(queues.items).toEqual([{ id: 'adhoc', waiting: 2, decided: 0 }])
    const next = await (
      await call('GET', '/review/queues/adhoc/next')
    ).json<{
      item: { title: string }
      position: number
      total: number
    }>()
    expect(next).toMatchObject({ item: { title: 'A fox' }, position: 1, total: 2 })
    const skipped = await (
      await call('GET', `/review/queues/adhoc/next?skip=${item.id}`)
    ).json<{ item: { title: string }; position: number }>()
    expect(skipped).toMatchObject({ item: { title: 'A hen' }, position: 2 })
  })

  it('asks why a rejection happens, accepts, and undoes the last verdict', async () => {
    const { item } = await (
      await call('GET', '/review/queues/adhoc/next')
    ).json<{
      item: { id: string }
    }>()
    const unexplained = await call('POST', '/review/verdicts', {
      itemId: item.id,
      verdict: 'reject',
    })
    expect(unexplained.status).toBe(400)
    const accepted = await call('POST', '/review/verdicts', { itemId: item.id, verdict: 'accept' })
    expect(await accepted.json()).toMatchObject({ status: 'accepted' })
    const after = await (
      await call('GET', '/review/queues/adhoc/next')
    ).json<{
      item: { title: string }
      position: number
    }>()
    expect(after).toMatchObject({ item: { title: 'A hen' }, position: 2 })
    const undone = await call('DELETE', `/review/verdicts/${item.id}`)
    expect(await undone.json()).toMatchObject({ status: 'waiting' })
    const history = await (
      await call('GET', '/review/items?asset=adhoc/image/job-1')
    ).json<{
      items: unknown[]
    }>()
    expect(history.items).toHaveLength(1)
  })
})
