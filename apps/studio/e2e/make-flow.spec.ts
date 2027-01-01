// The way through Make end to end (information-architecture.md, Make): typed words wait for their maker, a picture can
// be pasted or dropped, and a run says where it stands, why it failed, and runs again. The screens pass the probes with
// long words at every viewport.
import { expect, type Page, test, type TestInfo } from '@playwright/test'
import { fakeWorkerStudio, solidPng } from '../scripts/fakeWorkerWire.ts'
import { probePage } from './probes'

const OWNER_EMAIL = process.env['STUDIO_E2E_OWNER'] ?? 'owner@studio.test'
/** A page with a run on it reads again every five seconds. */
const SEEN_WITHIN_MS = 20_000

const LONG_WORDS =
  'A watercolour of a fishing harbour at first light with seven painted rowing boats, a stone quay and a lighthouse in the fog. Gulls over the nets; no people, no lettering.'
const PROVIDER_ERROR =
  'Replicate failed: Prediction failed: Async prediction failed: ModelError: Service is temporarily unavailable. Please try again later. (E004) (aVeryLongTraceWithoutASingleSpaceInItThatHasToBreakSomewhere0123456789)'

const TEAL = { bytes: solidPng(64, [51, 170, 119]), contentType: 'image/png', ext: 'png' }

const check = async (page: Page, name: string, testInfo: TestInfo) => {
  await page.waitForLoadState('networkidle')
  const touch = testInfo.project.use.hasTouch ?? false
  const findings = await probePage(page, touch, page.viewportSize()?.width ?? 0)
  await page.screenshot({ path: testInfo.outputPath(`${name}.png`), fullPage: true })
  expect(findings, `${name} probes`).toEqual([])
}

const prompt = (page: Page) => page.getByLabel('Prompt', { exact: true })
const question = (page: Page) => page.getByRole('heading', { name: 'What shall we make?' })
const menu = (page: Page, name: string) =>
  page.getByRole('navigation', { name: 'Main' }).getByRole('link', { name, exact: true }).click()

/** Hands the page a picture as a paste, or as a drop on its heading. */
const handPicture = (page: Page, as: 'paste' | 'drop') =>
  page.evaluate(async (type) => {
    const canvas = new OffscreenCanvas(640, 480)
    const context = canvas.getContext('2d')
    if (!context) throw new Error('no 2d context')
    context.fillStyle = type === 'paste' ? '#3b6ab0' : '#b06a3b'
    context.fillRect(0, 0, 640, 480)
    const data = new DataTransfer()
    data.items.add(new File([await canvas.convertToBlob()], 'own.png', { type: 'image/png' }))
    const all = { bubbles: true, cancelable: true }
    const event =
      type === 'paste'
        ? new ClipboardEvent('paste', { ...all, clipboardData: data })
        : new DragEvent('drop', { ...all, dataTransfer: data })
    document.querySelector('h2')?.dispatchEvent(event)
  }, as)

test.beforeEach(async ({ page }) => {
  const response = await page.request.post('/api/v1/development/sign-in', {
    data: { email: OWNER_EMAIL },
  })
  expect(response.ok()).toBe(true)
})

test('the words wait for their maker, and a picture can be pasted or dropped', async ({
  page,
}, testInfo) => {
  test.skip(testInfo.project.name !== 'desktop', 'one viewport is enough for the flow')
  await page.goto('/')
  await prompt(page).fill('A lighthouse at dusk')
  await page.getByRole('radio', { name: 'Sound' }).click()
  await expect(prompt(page)).toHaveValue('')
  await prompt(page).fill('waves on a pier')
  await menu(page, 'Library')
  await expect(page.getByRole('heading', { name: 'Library' }).first()).toBeVisible()
  await menu(page, 'Make')
  await expect(prompt(page)).toHaveValue('A lighthouse at dusk')
  await page.getByRole('radio', { name: 'Sound' }).click()
  await expect(prompt(page)).toHaveValue('waves on a pier')

  await menu(page, 'Make')
  for (const way of ['paste', 'drop'] as const) {
    await expect(question(page)).toBeVisible()
    await handPicture(page, way)
    await expect(page.getByRole('img', { name: 'Uploaded picture' })).toBeVisible()
    await expect(prompt(page)).toHaveValue('A lighthouse at dusk')
    await page.getByRole('button', { name: 'New picture' }).click()
  }

  await page.locator('.profile > summary').click()
  await page.getByRole('button', { name: 'Sign out' }).click()
  await expect(page).toHaveURL(/sign-in/u)
  await page.getByLabel('Sign in for development').fill(OWNER_EMAIL)
  await page.getByRole('button', { name: 'Sign in', exact: true }).click()
  await expect(question(page)).toBeVisible()
  await expect(prompt(page)).toHaveValue('')
})

test('a run says where it stands, and one that failed runs again', async ({ page }, testInfo) => {
  test.skip(testInfo.project.name !== 'desktop', 'one viewport is enough for the flow')
  test.setTimeout(120_000)
  const studio = fakeWorkerStudio(new URL(testInfo.project.use.baseURL ?? '').origin)
  const words = `A lighthouse, drawing ${Date.now()}`
  await page.goto('/')
  await prompt(page).fill(words)
  await prompt(page).press('Control+Enter')
  await expect(page.getByText('Waiting for a machine')).toBeVisible()
  const runId = new URL(page.url()).searchParams.get('v') ?? ''

  const worker = await studio.register(await studio.ownerCookie(OWNER_EMAIL))
  const socket = await studio.connect(worker.workerId, worker.authToken)
  /** Takes what is offered until it is ours; a local studio may hold jobs of before. */
  const takeOurs = async () => {
    for (;;) {
      const jobId = await socket.nextOffer()
      socket.send({ type: 'accept', jobId })
      if (jobId === runId) return
      await studio.completeWith(worker, jobId, TEAL, '')
      socket.send({ type: 'readyForMore' })
    }
  }
  const failOurs = () => {
    socket.send({ type: 'fail', jobId: runId, error: 'CUDA out of memory', retryable: false })
    socket.send({ type: 'readyForMore' })
  }
  const failed = page.getByText('Failed: the machine ran out of memory')
  try {
    await takeOurs()
    await expect(page.getByText('On a machine', { exact: true })).toBeVisible({
      timeout: SEEN_WITHIN_MS,
    })
    await expect(page.getByText(/^For under a minute/u)).toBeVisible()
    failOurs()
    await expect(failed).toBeVisible({ timeout: SEEN_WITHIN_MS })
    await page.getByRole('button', { name: 'Run again' }).click()
    await expect(failed).toBeHidden()
    await takeOurs()
    failOurs()
    await expect(failed).toBeVisible({ timeout: SEEN_WITHIN_MS })

    await menu(page, 'Make')
    const needs = page.getByRole('region', { name: 'Needs you' })
    await expect(needs).toBeVisible()
    const all = needs.getByRole('button', { name: 'See them' })
    if (await all.isVisible()) await all.click()
    const row = needs
      .getByRole('listitem')
      .filter({ hasText: words.slice(0, 12) })
      .last()
    await row.getByRole('button', { name: 'Run again' }).click()
    await takeOurs()
    await studio.completeWith(worker, runId, TEAL, '')
    await page.goto(`/?v=${runId}`)
    await expect(page.getByRole('img', { name: words })).toBeVisible({ timeout: SEEN_WITHIN_MS })
    await expect(page.getByRole('button', { name: /^Make version 2/u })).toContainText('free')
  } finally {
    socket.stop()
  }
})

test('long words and errors at every width', async ({ page }, testInfo) => {
  const now = Date.now()
  const ago = (minutes: number) => new Date(now - minutes * 60_000).toISOString()
  const picture = (id: string, over: object) => ({
    id,
    parentId: null,
    origin: 'generate',
    prompt: LONG_WORDS,
    role: 'generate',
    modelId: 'qwen-image-2512',
    route: 'local',
    status: 'pending',
    error: null,
    asset: null,
    picturePath: null,
    width: 1184,
    height: 880,
    estimateMicroUsd: 0,
    shape: null,
    startedAt: null,
    createdAt: ago(9),
    ...over,
  })
  const failed = { status: 'failed', error: PROVIDER_ERROR }
  const images = [
    picture('waits', {}),
    picture('runs', { startedAt: ago(3) }),
    picture('provider', { ...failed, route: 'hosted', modelId: 'gemini-nano-banana-3' }),
    picture('machine', failed),
  ]
  const drawing = {
    id: 'drawing',
    modelId: 'unlimited-svg',
    temperature: 0,
    drawingPath: null,
    startedAt: null,
    createdAt: ago(20),
    settledAt: ago(10),
    ...failed,
  }
  await page.route('**/api/v1/playground/images?**', (route) => route.fulfill({ json: { images } }))
  await page.route('**/api/v1/playground/svgs', (route) =>
    route.fulfill({ json: { svgs: [drawing] } }),
  )
  await page.route('**/api/v1/playground/pace?**', (route) =>
    route.fulfill({
      json: {
        waiting: 100,
        secondsByModel: {
          'qwen-image-2512': 91,
          'qwen-image-edit-2511': 104,
          'unlimited-svg': 130,
        },
      },
    }),
  )
  await page.goto('/')
  const needs = page.getByRole('region', { name: 'Needs you' })
  await needs.getByRole('button', { name: 'See them' }).click()
  await check(page, 'flow-start', testInfo)
  await page.goto('/?v=waits')
  await expect(page.getByText('100 or more runs wait.')).toBeVisible()
  await check(page, 'flow-waits', testInfo)
  await page.goto('/?v=runs')
  await expect(page.getByText('For 3 min, usually about 90 s.')).toBeVisible()
  await check(page, 'flow-runs', testInfo)
  await page.goto('/?v=provider')
  await page.getByText('What the machine said').click()
  await expect(page.getByRole('button', { name: /^Run again US\$/u })).toBeVisible()
  await check(page, 'flow-failed', testInfo)
  await page.goto('/?mode=svg&run=drawing')
  await expect(page.getByRole('button', { name: 'Run again' })).toBeVisible()
  await check(page, 'flow-drawing', testInfo)
})
