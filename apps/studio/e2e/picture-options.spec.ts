// Make's picture options end to end (information-architecture.md, Make; models-and-profiles.md, "Parameters"): the
// composer keeps the model's parameters behind Options, passes the probes open at every width, and a picture is asked
// with the values typed; Edit offers the options of the model its words run.
import { expect, type Page, test, type TestInfo } from '@playwright/test'
import { probePage } from './probes'

const OWNER_EMAIL = process.env['STUDIO_E2E_OWNER'] ?? 'owner@studio.test'

const check = async (page: Page, name: string, testInfo: TestInfo) => {
  await page.waitForLoadState('networkidle')
  const touch = testInfo.project.use.hasTouch ?? false
  const findings = await probePage(page, touch, page.viewportSize()?.width ?? 0)
  await page.screenshot({ path: testInfo.outputPath(`${name}.png`), fullPage: true })
  expect(findings, `${name} probes`).toEqual([])
}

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

test.beforeEach(async ({ page }) => {
  const response = await page.request.post('/api/v1/development/sign-in', {
    data: { email: OWNER_EMAIL },
  })
  expect(response.ok()).toBe(true)
})

test("a picture is asked with the model's options typed", async ({ page }, testInfo) => {
  await page.goto('/make')
  // The dev thread keeps earlier pictures: a new one starts from words, whatever the thread holds.
  await expect(page.getByLabel('Prompt')).toBeVisible()
  const fresh = page.getByRole('button', { name: 'New picture' })
  if ((await fresh.count()) > 0) await fresh.click()
  const options = page.getByRole('button', { name: 'Options' })
  await expect(options).toHaveAttribute('aria-expanded', 'false')
  await check(page, 'picture-composer', testInfo)

  await options.click()
  await expect(page.getByLabel('Steps', { exact: true })).toBeVisible()
  await page.getByText('Model settings', { exact: true }).click()
  await expect(page.getByLabel('Sampler', { exact: true })).toBeVisible()
  await check(page, 'picture-options', testInfo)

  await page.getByLabel('Steps', { exact: true }).fill('12')
  await expect(page.getByRole('button', { name: 'Options · 1' })).toBeVisible()
  await page.getByLabel('Prompt').fill('A lighthouse at dusk')
  const asked = page.waitForRequest((request) => request.url().endsWith('/images/generate'))
  const answer = page.waitForResponse((response) => response.url().endsWith('/images/generate'))
  await page.getByRole('button', { name: /Make a picture/ }).click()
  expect((await asked).postDataJSON()).toMatchObject({
    prompt: 'A lighthouse at dusk',
    parameters: { steps: 12 },
  })
  expect((await answer).status()).toBe(202)
  await expect(page.getByText('Making this version')).toBeVisible()
  await check(page, 'picture-options-sent', testInfo)
})

test('Edit offers the options of the model its words run', async ({ page }, testInfo) => {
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
  // The URL changes before Edit's loader lands; Image's composer has a Prompt and Options too.
  await expect(page.getByRole('button', { name: /Draw the shape to edit/ })).toBeVisible()
  await page.getByLabel('Prompt').fill('make it blue')
  await page.getByRole('button', { name: 'Options' }).click()
  await expect(page.getByLabel('Steps', { exact: true })).toBeVisible()
  await check(page, 'picture-options-edit', testInfo)
})

test("a typed value becomes your default over the team's, and each resets", async ({
  page,
}, testInfo) => {
  await page.goto('/make')
  await expect(page.getByLabel('Prompt')).toBeVisible()
  const fresh = page.getByRole('button', { name: 'New picture' })
  if ((await fresh.count()) > 0) await fresh.click()
  await page.getByRole('button', { name: 'Options' }).click()
  const steps = page.getByLabel('Steps', { exact: true })
  const field = page.locator('.parameter-field').filter({ has: steps })

  await steps.fill('14')
  await page.getByRole('button', { name: "Make 14 the team's default for Steps" }).click()
  await expect(field.getByText(/^Default 14, the team's; the model's is/)).toBeVisible()
  await steps.fill('11')
  await page.getByRole('button', { name: 'Make 11 your default for Steps' }).click()
  await expect(field.getByText(/^Default 11, yours; the team's is 14, the model's/)).toBeVisible()
  await steps.fill('')
  await check(page, 'picture-own-default', testInfo)

  await page.getByRole('button', { name: 'Reset your Steps to 14' }).click()
  await expect(field.getByText(/^Default 14, the team's/)).toBeVisible()
  await page.getByRole('button', { name: /^Reset the team's Steps to/ }).click()
  await expect(field.getByText(/^Default \d+$/)).toBeVisible()
})
