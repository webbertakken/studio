// The Create workflow end to end (information-architecture.md, Make: 3D): the stages and their settings pass the
// probes at every viewport, and a picture becomes a 3D model stage by stage, on a fake worker that speaks the wire.
import { expect, type Page, test, type TestInfo } from '@playwright/test'
import { z } from 'zod'
import { fakeWorkerStudio } from '../scripts/fakeWorkerWire.ts'
import { cubeGlb } from './fixtures/glb.ts'
import { probePage } from './probes'

const OWNER_EMAIL = process.env['STUDIO_E2E_OWNER'] ?? 'owner@studio.test'
/** A run reads its job again every five seconds; a stage shows within a few reads. */
const SEEN_WITHIN_MS = 20_000

const runs = z.object({
  meshes: z.array(z.object({ id: z.string(), status: z.string(), parameters: z.unknown() })),
})

// A 64 x 48 PNG, solid grey, as the maker's own picture.
const picturePng = async (page: Page) =>
  page.evaluate(async () => {
    const canvas = document.createElement('canvas')
    canvas.width = 64
    canvas.height = 48
    const context = canvas.getContext('2d')
    if (!context) throw new Error('no 2d context')
    context.fillStyle = '#808080'
    context.fillRect(0, 0, 64, 48)
    const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, 'image/png'))
    if (!blob) throw new Error('no png')
    return [...new Uint8Array(await blob.arrayBuffer())]
  })

const listRuns = async (page: Page) =>
  runs.parse(await (await page.request.get('/api/v1/playground/meshes')).json()).meshes

const check = async (page: Page, name: string, testInfo: TestInfo) => {
  await page.waitForLoadState('networkidle')
  const touch = testInfo.project.use.hasTouch ?? false
  const findings = await probePage(page, touch, page.viewportSize()?.width ?? 0)
  await page.screenshot({ path: testInfo.outputPath(`${name}.png`), fullPage: true })
  expect(findings, `${name} probes`).toEqual([])
}

const pickOwnPicture = async (page: Page) => {
  const bytes = await picturePng(page)
  await page.getByLabel('Start from a picture of your own').setInputFiles({
    name: 'dragon.png',
    mimeType: 'image/png',
    buffer: Buffer.from(bytes),
  })
  await expect(page.getByText('From dragon.png')).toBeVisible()
}

const stageChip = (page: Page, name: RegExp) =>
  page.getByRole('list', { name: 'Stages' }).getByRole('button', { name })

test.beforeEach(async ({ page }) => {
  const response = await page.request.post('/api/v1/development/sign-in', {
    data: { email: OWNER_EMAIL },
  })
  expect(response.ok()).toBe(true)
})

test('the stages and their settings', async ({ page }, testInfo) => {
  await page.goto('/make?mode=3d')
  await pickOwnPicture(page)
  await check(page, 'create-composer', testInfo)

  await stageChip(page, /Refine/u).click()
  await expect(page.getByRole('region', { name: 'Refine settings' })).toBeVisible()
  await page.getByRole('region', { name: 'Refine settings' }).getByText('More settings').click()
  await check(page, 'create-refine-settings', testInfo)

  await page.getByRole('switch', { name: 'Refine stage' }).uncheck()
  await expect(stageChip(page, /Refine/u)).toContainText('off')
  await expect(page.getByRole('region', { name: 'Refine settings' })).toHaveCount(0)
  await check(page, 'create-refine-off', testInfo)
})

test('a picture becomes a 3D model, stage by stage', async ({ page }, testInfo) => {
  test.skip(testInfo.project.name !== 'desktop', 'one viewport is enough for the flow')
  const studio = fakeWorkerStudio(new URL(testInfo.project.use.baseURL ?? '').origin, ['mesh'])
  const worker = await studio.register(await studio.ownerCookie(OWNER_EMAIL))
  const socket = await studio.connect(worker.workerId, worker.authToken)
  const glb = {
    bytes: new Uint8Array(cubeGlb([0.2, 0.7, 0.4, 1])),
    contentType: 'model/gltf-binary',
    ext: 'glb',
  }
  try {
    expect(socket.accepts, 'the studio takes progress frames').toContain('progress')
    await page.goto('/make?mode=3d')
    await pickOwnPicture(page)
    await page.getByRole('switch', { name: 'Refine stage' }).uncheck()
    await stageChip(page, /Texture/u).click()
    await page.getByLabel('Triangles').fill('80000')
    await expect(page.getByRole('button', { name: /^Create/u })).toContainText('free · about')
    const before = new Set((await listRuns(page)).map((each) => each.id))
    await page.getByRole('button', { name: /^Create/u }).click()

    // The run is the one the list did not hold before the press.
    const made = async () => (await listRuns(page)).find((each) => !before.has(each.id))
    await expect.poll(async () => (await made())?.id, { timeout: SEEN_WITHIN_MS }).toBeDefined()
    const run = await made()
    expect(run).toMatchObject({
      status: 'pending',
      parameters: { refine: false, triangles: 80000 },
    })
    const runId = run?.id ?? ''

    // A local studio may still hold mesh jobs queued before: each is completed in turn, ours watched.
    for (;;) {
      const jobId = await socket.nextOffer()
      socket.send({ type: 'accept', jobId })
      socket.send({ type: 'progress', jobId, stage: 'shape', step: 1, steps: 2 })
      if (jobId === runId) {
        const stages = page.getByRole('status').getByRole('list', { name: 'Progress' })
        await expect(stages.getByRole('listitem').first()).toContainText('running', {
          timeout: SEEN_WITHIN_MS,
        })
        await expect(stages.getByRole('listitem')).toHaveCount(2)
        await page.screenshot({ path: testInfo.outputPath('create-shape-running.png') })
      }
      socket.send({ type: 'progress', jobId, stage: 'texture', step: 2, steps: 2 })
      if (jobId === runId) {
        await expect(
          page
            .getByRole('status')
            .getByRole('list', { name: 'Progress' })
            .getByRole('listitem')
            .last(),
        ).toContainText('running', { timeout: SEEN_WITHIN_MS })
        await page.screenshot({ path: testInfo.outputPath('create-texture-running.png') })
      }
      await studio.completeWith(worker, jobId, glb, '')
      socket.send({ type: 'readyForMore' })
      if (jobId === runId) break
    }

    const viewer = page.getByRole('application', { name: /^3D model made with/u })
    await expect(viewer).toBeVisible({ timeout: SEEN_WITHIN_MS })
    await expect(page.getByRole('button', { name: 'Reset view' })).toBeEnabled({
      timeout: SEEN_WITHIN_MS,
    })
    await expect(page.getByText('Refine off · Triangles 80,000')).toBeVisible()
    await expect(page.getByRole('link', { name: 'Download' })).toHaveAttribute(
      'href',
      `/api/v1/playground/meshes/${runId}/model`,
    )
    await viewer.focus()
    await page.keyboard.press('ArrowLeft')
    await page.getByRole('button', { name: 'Rim' }).click()
    await expect(page.getByRole('button', { name: 'Rim' })).toHaveAttribute('aria-pressed', 'true')
    await check(page, 'create-landed', testInfo)
  } finally {
    socket.stop()
  }
})
