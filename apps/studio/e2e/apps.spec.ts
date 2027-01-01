import { expect, type Page, test, type TestInfo } from '@playwright/test'
// A connected app in the shell end to end (connected-apps.md: In the shell, Session handoff,
// Messages): the owner adds and approves a loopback app; its entry opens it in the frame, the
// session is handed over, its navigation shows in the address bar and its notes as toasts.
import { createServer, type Server } from 'node:http'
import { probePage } from './probes'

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

// The app: says it is ready, shows the member it was handed and the page it is on, and moves and notifies on request.
// It keeps its own history, as every app does: a move of its own is a step, one the studio asks for is none.
const page = (studioOrigin: string) => `<!doctype html><meta charset="utf-8"><title>Bench</title>
<p id="who">Waiting for the studio</p>
<p id="where"></p>
<button id="go" type="button">Open pack 3</button>
<button id="note" type="button">Say saved</button>
<script>
  const studio = ${JSON.stringify(studioOrigin)}
  const show = () => (document.getElementById('where').textContent = 'On ' + location.pathname)
  const tell = () => parent.postMessage({ type: 'app:navigate', path: location.pathname }, studio)
  show()
  addEventListener('message', (event) => {
    if (event.origin !== studio || event.source !== parent) return
    if (event.data.type === 'studio:session')
      document.getElementById('who').textContent = 'Signed in as ' + event.data.member.name
    if (event.data.type === 'studio:navigate') {
      history.replaceState(null, '', event.data.path)
      show()
    }
  })
  addEventListener('popstate', () => {
    show()
    tell()
  })
  document.getElementById('go').onclick = () => {
    history.pushState(null, '', '/bench/pack-3')
    show()
    tell()
  }
  document.getElementById('note').onclick = () =>
    parent.postMessage({ type: 'app:notify', level: 'success', message: 'Saved' }, studio)
  parent.postMessage({ type: 'app:ready', version: 'e2e' }, studio)
</script>`

let server: Server

const check = async (page: Page, name: string, testInfo: TestInfo) => {
  await page.waitForLoadState('networkidle')
  const touch = testInfo.project.use.hasTouch ?? false
  const findings = await probePage(page, touch, page.viewportSize()?.width ?? 0)
  await page.screenshot({ path: testInfo.outputPath(`${name}.png`), fullPage: true })
  expect(findings, `${name} probes`).toEqual([])
}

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

test('a connected app installed from the store opens in the shell with the member handed over', async ({
  page: studio,
}, testInfo) => {
  await studio.request.post('/api/v1/development/sign-in', { data: { email: OWNER_EMAIL } })
  await studio.request.delete(`/api/v1/apps/${manifest.id}`)

  await studio.goto('/settings')
  await studio.getByLabel('App origin').fill(APP_ORIGIN)
  await studio.getByRole('button', { name: 'Add app' }).click()
  await expect(studio.getByText(/Waiting for approval/)).toBeVisible()
  await studio.getByRole('button', { name: 'Approve' }).click()
  await expect(studio.locator('.app-secret-value')).toHaveText(/^[0-9a-f]{64}$/)
  await expect(studio.getByRole('link', { name: 'Bench', exact: true })).toHaveCount(0)

  // The store (connected-apps.md, App store): approved, the app waits there until its person installs it.
  await studio.goto('/apps')
  await expect(studio.getByRole('button', { name: 'Install Workbench' })).toBeVisible()
  await check(studio, 'store-offered', testInfo)
  await studio.getByRole('button', { name: 'Install Workbench' }).click()
  await expect(studio.getByText('Installed')).toBeVisible()
  await check(studio, 'store-installed', testInfo)

  // Its tools stand there, and never in the menu, which says where the open one belongs.
  const before = studio.url()
  await expect(studio.getByRole('link', { name: 'Bench', exact: true })).toHaveCount(1)
  await studio
    .getByRole('navigation', { name: 'Tools of Workbench' })
    .getByRole('link', { name: 'Bench', exact: true })
    .click()
  if (await studio.locator('.rail').isVisible())
    await expect(studio.locator('.rail').getByRole('link', { name: 'Apps' })).toHaveAttribute(
      'aria-current',
      'page',
    )
  await expect(studio).toHaveURL(/\/apps\/e2e-app\/bench$/)
  const app = studio.frameLocator('iframe[title="Workbench: Bench"]')
  await expect(app.locator('#who')).toHaveText('Signed in as owner')
  const where = app.locator('#where')
  await expect(where).toHaveText('On /bench')

  // A move of the app is one step of the history: each press of Back or Forward goes one page.
  await app.getByRole('button', { name: 'Open pack 3' }).click()
  await expect(studio).toHaveURL(/\/apps\/e2e-app\/bench\/pack-3$/)
  await studio.goBack()
  await expect(studio).toHaveURL(/\/apps\/e2e-app\/bench$/)
  await expect(where).toHaveText('On /bench')
  await studio.goForward()
  await expect(studio).toHaveURL(/\/apps\/e2e-app\/bench\/pack-3$/)
  await expect(where).toHaveText('On /bench/pack-3')
  await studio.goBack()
  await expect(where).toHaveText('On /bench')
  await studio.goBack()
  await expect(studio).toHaveURL(before)
  await studio.goForward()
  await expect(app.locator('#who')).toHaveText('Signed in as owner')

  await app.getByRole('button', { name: 'Say saved' }).click()
  await expect(studio.getByText('Saved')).toBeVisible()

  await studio.request.delete(`/api/v1/apps/${manifest.id}`)
})
