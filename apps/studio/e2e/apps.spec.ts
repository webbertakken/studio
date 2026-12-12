import { expect, test } from '@playwright/test'
// A connected app in the shell end to end (connected-apps.md: In the shell, Session handoff,
// Messages): the owner adds and approves a loopback app; its entry opens it in the frame, the
// session is handed over, its navigation shows in the address bar and its notes as toasts.
import { createServer, type Server } from 'node:http'

const OWNER_EMAIL = process.env['STUDIO_E2E_OWNER'] ?? 'owner@studio.test'
const APP_PORT = 5491
const APP_ORIGIN = `http://127.0.0.1:${APP_PORT}`

const manifest = {
  manifestVersion: 1,
  id: 'e2e-app',
  name: 'Workbench',
  origin: APP_ORIGIN,
  icon: `${APP_ORIGIN}/icon.svg`,
  entries: [{ id: 'bench', label: 'Bench', path: '/bench' }],
  scopes: ['assets:read'],
  destinations: [],
}

// The app: says it is ready, shows the member it was handed, and moves and notifies on request.
const page = (studioOrigin: string) => `<!doctype html><meta charset="utf-8"><title>Bench</title>
<p id="who">Waiting for the studio</p>
<button id="go" type="button">Open pack 3</button>
<button id="note" type="button">Say saved</button>
<script>
  const studio = ${JSON.stringify(studioOrigin)}
  addEventListener('message', (event) => {
    if (event.origin !== studio || event.source !== parent) return
    if (event.data.type === 'studio:session')
      document.getElementById('who').textContent = 'Signed in as ' + event.data.member.name
    if (event.data.type === 'studio:navigate')
      document.getElementById('who').textContent = 'Moved to ' + event.data.path
  })
  document.getElementById('go').onclick = () =>
    parent.postMessage({ type: 'app:navigate', path: '/bench/pack-3' }, studio)
  document.getElementById('note').onclick = () =>
    parent.postMessage({ type: 'app:notify', level: 'success', message: 'Saved' }, studio)
  parent.postMessage({ type: 'app:ready', version: 'e2e' }, studio)
</script>`

let server: Server

test.beforeAll(async ({ baseURL }) => {
  const studioOrigin = new URL(baseURL ?? '').origin
  server = createServer((request, response) => {
    if (request.url === '/.well-known/studio-app.json') {
      response.writeHead(200, { 'content-type': 'application/json' })
      response.end(JSON.stringify(manifest))
      return
    }
    if (request.url === '/icon.svg') {
      response.writeHead(200, { 'content-type': 'image/svg+xml' })
      response.end(
        '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 20 20"><circle cx="10" cy="10" r="9" fill="#8ac"/></svg>',
      )
      return
    }
    response.writeHead(200, {
      'content-type': 'text/html',
      'content-security-policy': `frame-ancestors ${studioOrigin}`,
    })
    response.end(page(studioOrigin))
  })
  await new Promise<void>((resolve) => server.listen(APP_PORT, '127.0.0.1', resolve))
})

test.afterAll(async () => {
  await new Promise((resolve) => server.close(resolve))
})

test('a connected app opens in the shell with the member handed over', async ({ page: studio }) => {
  await studio.request.post('/api/v1/development/sign-in', { data: { email: OWNER_EMAIL } })
  await studio.request.delete(`/api/v1/apps/${manifest.id}`)

  await studio.goto('/settings')
  await studio.getByLabel('App origin').fill(APP_ORIGIN)
  await studio.getByRole('button', { name: 'Add app' }).click()
  await expect(studio.getByText(/Waiting for approval/)).toBeVisible()
  await studio.getByRole('button', { name: 'Approve' }).click()
  await expect(studio.locator('.app-secret-value')).toHaveText(/^[0-9a-f]{64}$/)

  const menu = studio.locator('.rail, .page')
  await menu.getByRole('link', { name: 'Bench' }).first().click()
  await expect(studio).toHaveURL(/\/apps\/e2e-app\/bench$/)
  const app = studio.frameLocator('iframe[title="Workbench: Bench"]')
  await expect(app.locator('#who')).toHaveText('Signed in as owner')

  await app.getByRole('button', { name: 'Open pack 3' }).click()
  await expect(studio).toHaveURL(/\/apps\/e2e-app\/bench\/pack-3$/)
  await studio.goBack()
  await expect(app.locator('#who')).toHaveText('Moved to /bench')

  await app.getByRole('button', { name: 'Say saved' }).click()
  await expect(studio.getByText('Saved')).toBeVisible()

  await studio.request.delete(`/api/v1/apps/${manifest.id}`)
})
