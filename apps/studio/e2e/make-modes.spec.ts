// Make's modes end to end (information-architecture.md, Make): each ready mode passes the probes at
// every viewport, and an edit by shape reaches the studio as the work's next version.
import { expect, type Page, test, type TestInfo } from '@playwright/test'
import { probePage } from './probes'

const OWNER_EMAIL = process.env['STUDIO_E2E_OWNER'] ?? 'owner@studio.test'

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

const check = async (page: Page, name: string, testInfo: TestInfo) => {
  await page.waitForLoadState('networkidle')
  const touch = testInfo.project.use.hasTouch ?? false
  const findings = await probePage(page, touch, page.viewportSize()?.width ?? 0)
  await page.screenshot({ path: testInfo.outputPath(`${name}.png`) })
  expect(findings, `${name} probes`).toEqual([])
}

test.beforeEach(async ({ page }) => {
  const response = await page.request.post('/api/v1/development/sign-in', {
    data: { email: OWNER_EMAIL },
  })
  expect(response.ok()).toBe(true)
})

test('every ready mode', async ({ page }, testInfo) => {
  const modes = (await (await page.request.get('/api/v1/playground/modes')).json()) as {
    ready: string[]
  }
  for (const mode of modes.ready) {
    await page.goto(`/make?mode=${mode}`)
    await expect(page.getByRole('main')).toBeVisible()
    if (modes.ready.length > 1)
      await expect(page.getByRole('radio', { name: new RegExp(`^${mode}$`, 'i') })).toBeChecked()
    await check(page, `make-${mode}`, testInfo)
  }
})

test('an edit by shape becomes the next version', async ({ page }, testInfo) => {
  test.skip(testInfo.project.name !== 'desktop', 'one viewport is enough for the flow')
  await page.goto('/make')
  const bytes = await picturePng(page)
  await page.getByLabel('Start from a picture').setInputFiles({
    name: 'grey.png',
    mimeType: 'image/png',
    buffer: Buffer.from(bytes),
  })
  await expect(page.getByRole('img', { name: 'Uploaded picture' })).toBeVisible()
  await page.getByRole('radio', { name: 'Edit' }).click()
  await expect(page).toHaveURL(/mode=edit/)
  const layer = page.getByRole('button', { name: /Draw the shape to edit/ })
  const box = await layer.boundingBox()
  if (!box) throw new Error('the shape layer has no box')
  await page.mouse.move(box.x + box.width * 0.3, box.y + box.height * 0.3)
  await page.mouse.down()
  await page.mouse.move(box.x + box.width * 0.6, box.y + box.height * 0.7, { steps: 4 })
  await page.mouse.up()
  await expect(page.getByRole('button', { name: 'Clear shape' })).toBeVisible()
  await page.getByLabel('Prompt').fill('remove the grey')
  const answer = page.waitForResponse((response) => response.url().endsWith('/edit'))
  await page.getByRole('button', { name: /Make version 2/ }).click()
  const response = await answer
  // A run starts (a version joins) or is refused with its reason in the composer; never silence.
  if (response.ok()) await expect(page.getByRole('button', { name: /Version 2/ })).toBeVisible()
  else await expect(page.locator('.composer-refusal')).toBeVisible()
  await check(page, 'make-edit-sent', testInfo)
})
