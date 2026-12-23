// The Library end to end (information-architecture.md, Library): a 3D model made on a fake worker shows by the picture
// it was made from until its viewer draws it, opens in the viewer; a picture shows as a tile by its small version and
// opens whole; and the page passes the probes at every viewport.
import { expect, type Locator, type Page, test, type TestInfo } from '@playwright/test'
import { fakeWorkerStudio } from '../scripts/fakeWorkerWire.ts'
import { cubeGlb } from './fixtures/glb.ts'
import { probePage } from './probes'

const OWNER_EMAIL = process.env['STUDIO_E2E_OWNER'] ?? 'owner@studio.test'
const MESH_MODEL = 'trellis2-ultrashape'
const SEEN_WITHIN_MS = 20_000

const check = async (page: Page, name: string, testInfo: TestInfo) => {
  await page.waitForLoadState('networkidle')
  const touch = testInfo.project.use.hasTouch ?? false
  const findings = await probePage(page, touch, page.viewportSize()?.width ?? 0)
  await page.screenshot({ path: testInfo.outputPath(`${name}.png`), fullPage: true })
  expect(findings, `${name} probes`).toEqual([])
}

/** A PNG, solid teal: by default 64 x 48, as the picture a model is made from. */
const picturePng = (page: Page, size = { width: 64, height: 48 }) =>
  page.evaluate(async ({ width, height }) => {
    const canvas = document.createElement('canvas')
    canvas.width = width
    canvas.height = height
    const context = canvas.getContext('2d')
    if (!context) throw new Error('no 2d context')
    context.fillStyle = '#2a8f87'
    context.fillRect(0, 0, width, height)
    const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, 'image/png'))
    if (!blob) throw new Error('no png')
    return [...new Uint8Array(await blob.arrayBuffer())]
  }, size)

const widthOf = (image: Locator) =>
  image.evaluate((element: HTMLImageElement) => element.naturalWidth)

test.beforeEach(async ({ page }) => {
  await page.request.post('/api/v1/development/sign-in', { data: { email: OWNER_EMAIL } })
})

test('a 3D model shows by its picture and turns in the viewer', async ({ page }, testInfo) => {
  test.skip(testInfo.project.name !== 'desktop', 'one viewport is enough for the flow')
  const studio = fakeWorkerStudio(new URL(testInfo.project.use.baseURL ?? '').origin, ['mesh'])
  const worker = await studio.register(await studio.ownerCookie(OWNER_EMAIL))
  const socket = await studio.connect(worker.workerId, worker.authToken)
  try {
    await page.goto('/library')
    const created = await page.request.post('/api/v1/playground/meshes', {
      multipart: {
        file: {
          name: 'teal.png',
          mimeType: 'image/png',
          buffer: Buffer.from(await picturePng(page)),
        },
        modelId: MESH_MODEL,
      },
    })
    expect(created.status()).toBe(201)
    const { mesh } = (await created.json()) as { mesh: { id: string } }
    const glb = {
      bytes: new Uint8Array(cubeGlb([0.2, 0.7, 0.4, 1])),
      contentType: 'model/gltf-binary',
      ext: 'glb',
    }
    // A local studio may still hold mesh jobs queued before: each is completed in turn.
    for (;;) {
      const jobId = await socket.nextOffer()
      socket.send({ type: 'accept', jobId })
      await studio.completeWith(worker, jobId, glb, '')
      socket.send({ type: 'readyForMore' })
      if (jobId === mesh.id) break
    }

    await page.goto('/library?kind=model')
    const tile = page.getByRole('list', { name: 'Library' }).getByRole('link').first()
    await expect(tile).toContainText('3D', { timeout: SEEN_WITHIN_MS })
    await expect
      .poll(() => tile.locator('img').evaluate((image: HTMLImageElement) => image.naturalWidth))
      .toBe(64)
    await tile.click()
    await expect(page.getByRole('application', { name: /^3D model by owner/u })).toBeVisible({
      timeout: SEEN_WITHIN_MS,
    })
    await expect(page.getByRole('link', { name: 'Download' })).toHaveAttribute(
      'href',
      `/api/v1/library/items/model.${mesh.id}/file`,
    )
    await check(page, 'library-model', testInfo)

    // The viewer that showed the model drew it once: its tile shows the model from now on, not what it was made from.
    await expect
      .poll(() => tile.locator('img').evaluate((image: HTMLImageElement) => image.naturalWidth))
      .toBe(640)
    const item = await page.request.get(`/api/v1/library/items/model.${mesh.id}`)
    expect(await item.json()).toMatchObject({ wantsPoster: false, width: 640, height: 640 })
  } finally {
    socket.stop()
  }
})

test('a picture shows as a tile by its small version and opens whole', async ({
  page,
}, testInfo) => {
  test.skip(testInfo.project.name !== 'desktop', 'one viewport is enough for the flow')
  const studio = fakeWorkerStudio(new URL(testInfo.project.use.baseURL ?? '').origin)
  const worker = await studio.register(await studio.ownerCookie(OWNER_EMAIL))
  const socket = await studio.connect(worker.workerId, worker.authToken)
  const prompt = `Teal field ${Date.now()}`
  const library = `/library?words=${encodeURIComponent(prompt)}`
  const tile = page.getByRole('list', { name: 'Library' }).getByRole('link').first()
  await page.goto('/library')
  const bytes = new Uint8Array(await picturePng(page, { width: 1184, height: 880 }))
  const listed = async () => {
    const answer = await page.request.get(`/api/v1${library.replace('?', '/items?')}`)
    return ((await answer.json()) as { items: { id: string; wantsPoster: boolean }[] }).items[0]
  }
  try {
    const started = await page.request.post('/api/v1/playground/images/generate', {
      data: { prompt },
    })
    expect(started.ok(), await started.text()).toBe(true)
    // A local studio may still hold jobs queued before: each is completed in turn until this one is in the library.
    while (!(await listed())) {
      const jobId = await socket.nextOffer()
      socket.send({ type: 'accept', jobId })
      await studio.completeWith(
        worker,
        jobId,
        { bytes, contentType: 'image/png', ext: 'png' },
        prompt,
      )
      socket.send({ type: 'readyForMore' })
    }
  } finally {
    socket.stop()
  }

  // Nobody has shown it yet: its tile shows the picture itself, and gives the small version.
  await page.goto(library)
  await expect.poll(() => widthOf(tile.locator('img'))).toBe(1184)
  await expect.poll(async () => (await listed())?.wantsPoster).toBe(false)

  await page.goto(library)
  await expect.poll(() => widthOf(tile.locator('img'))).toBe(640)
  await tile.click()
  const opened = page.getByRole('complementary').getByRole('img', { name: prompt })
  await expect.poll(() => widthOf(opened)).toBe(1184)
  await check(page, 'library-picture', testInfo)
})

test('the library passes the probes', async ({ page }, testInfo) => {
  await page.goto('/library')
  await expect(page.getByRole('searchbox', { name: 'Search the library' })).toBeVisible()
  await check(page, 'library', testInfo)
})
