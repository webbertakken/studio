import { expect, type Page, test } from '@playwright/test'
// A connected app end to end against its local dev server (connected-apps.md): it opens in its
// frame with the member's session, its backend queues with a server token, a fake worker makes
// the picture, and the job's delivery lands in the app. Runs only when an app is attached locally:
// STUDIO_E2E_APP_ORIGIN (its dev Worker), STUDIO_E2E_APP_SECRET (its signing secret, which the app
// was started with), STUDIO_E2E_APP_PROJECT (a project whose pictures the app serves publicly).
import { createHmac } from 'node:crypto'
import { z } from 'zod'
import { FAKE_WORKER_MODEL, fakeWorkerStudio, readJson } from '../scripts/fakeWorkerWire.ts'

const OWNER_EMAIL = process.env['STUDIO_E2E_OWNER'] ?? 'owner@studio.test'
const APP_ORIGIN = process.env['STUDIO_E2E_APP_ORIGIN']
const APP_SECRET = process.env['STUDIO_E2E_APP_SECRET']
const APP_ID = process.env['STUDIO_E2E_APP_ID'] ?? 'minis'
const PROJECT = process.env['STUDIO_E2E_APP_PROJECT'] ?? 'game-of-elements'
const DESTINATION = process.env['STUDIO_E2E_APP_DESTINATION'] ?? 'game-assets'
/** Where the app serves the files it took in: `<base>/<project>/<kind>/<name>/latest.<ext>`. */
const APP_ASSETS = process.env['STUDIO_E2E_APP_ASSETS'] ?? '/graphics/api/assets'

test.skip(!APP_ORIGIN || !APP_SECRET, 'No connected app is attached locally')

const listedApps = z.object({
  items: z.array(
    z.object({
      id: z.string(),
      origin: z.string(),
      status: z.string(),
      entries: z.array(z.object({ id: z.string(), label: z.string() })),
    }),
  ),
})
const handed = z.object({ token: z.string(), scopes: z.array(z.string()) })
const deliveries = z.object({
  items: z.array(z.object({ status: z.string(), lastError: z.string().nullable() })),
})

const signed = (body: string) => {
  const seconds = Math.floor(Date.now() / 1000)
  const mac = createHmac('sha256', APP_SECRET ?? '')
    .update(`${seconds}.${body}`)
    .digest('hex')
  return `t=${seconds},v1=${mac}`
}

const signInAsOwner = async (page: Page) =>
  page.request.post('/api/v1/development/sign-in', { data: { email: OWNER_EMAIL } })

test('the app opens in its frame with the member session, linked to the app account', async ({
  page,
}) => {
  await signInAsOwner(page)
  const apps = listedApps.parse(await (await page.request.get('/api/v1/apps')).json())
  const app = apps.items.find((each) => each.id === APP_ID)
  expect(app?.status, `${APP_ID} is approved`).toBe('approved')
  expect(app?.origin).toBe(APP_ORIGIN)
  const entry = app?.entries[0]
  if (!entry) throw new Error(`${APP_ID} has no entries`)

  // The member links the app's account once, with a token the studio handed them.
  const { token } = handed.parse(
    await (await page.request.post(`/api/v1/apps/${APP_ID}/token`)).json(),
  )
  const linked = await page.request.post(`${APP_ORIGIN}/access/api/studio-links`, {
    data: { token },
  })
  expect(linked.status(), await linked.text()).toBe(200)

  // Every call the app makes from its frame carries the handed session, and is answered.
  const appCalls: { url: string; status: number }[] = []
  page.on('response', (response) => {
    const url = response.url()
    if (url.startsWith(`${APP_ORIGIN}/`) && url.includes('/api/'))
      appCalls.push({ url, status: response.status() })
  })
  await page.goto(`/apps/${APP_ID}/${entry.id}`)
  await expect(page.locator('.app-frame')).toHaveAttribute('data-state', 'ready', {
    timeout: 15_000,
  })
  const frame = page.frameLocator('.app-frame iframe')
  await expect(frame.locator('body')).toBeVisible()
  await expect(frame.getByText('Link your minis account')).toHaveCount(0)
  await expect.poll(() => appCalls.filter((call) => call.status === 200).length).toBeGreaterThan(0)
  expect(appCalls.filter((call) => call.status >= 400)).toEqual([])
})

test("the app's backend queues with its server token, and the picture comes home", async ({
  page,
}) => {
  const studio = fakeWorkerStudio(new URL(test.info().project.use.baseURL ?? '').origin)
  const cookie = await studio.ownerCookie(OWNER_EMAIL)
  const worker = await studio.register(cookie)
  const socket = await studio.connect(worker.workerId, worker.authToken)
  try {
    const ask = await page.request.post(`/api/v1/apps/${APP_ID}/server-token`, {
      headers: { 'studio-signature': signed('{}'), 'content-type': 'application/json' },
      data: '{}',
    })
    expect(ask.status(), await ask.text()).toBe(200)
    const server = handed.parse(await ask.json())
    expect(server.scopes).toEqual(expect.arrayContaining(['jobs:read', 'jobs:run']))
    const bearer = { authorization: `Bearer ${server.token}` }

    const jobId = `e2e-${Date.now()}`
    const created = await page.request.post('/api/v1/generation/jobs/create', {
      headers: bearer,
      data: {
        id: jobId,
        projectId: PROJECT,
        model: FAKE_WORKER_MODEL,
        task: { kind: 'image', prompt: 'a connected app proof' },
        deliverTo: { app: APP_ID, destination: DESTINATION },
      },
    })
    expect(created.status(), await created.text()).toBe(201)

    await studio.completeThrough(worker, socket, jobId, 'a connected app proof')
    const done = await readJson(
      await fetch(`${studio.generationBase}/jobs/${jobId}`, { headers: bearer }),
      z.object({ status: z.string() }),
      'Read job',
    )
    expect(done.status).toBe('done')

    const asset = `${PROJECT}/image/${jobId}`
    await expect
      .poll(
        async () =>
          deliveries
            .parse(
              await (
                await page.request.get(`/api/v1/deliveries?asset=${encodeURIComponent(asset)}`, {
                  headers: { cookie },
                })
              ).json(),
            )
            .items.map((each) => each.lastError ?? each.status),
        { timeout: 20_000 },
      )
      .toEqual(['delivered'])

    // The app serves the picture it took in, as its games load it.
    const served = await page.request.get(`${APP_ORIGIN}${APP_ASSETS}/${asset}/latest.png`)
    expect(served.status()).toBe(200)
    expect([...(await served.body()).subarray(1, 4)]).toEqual([0x50, 0x4e, 0x47])
  } finally {
    socket.stop()
  }
})
