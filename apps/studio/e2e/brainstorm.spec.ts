// Brainstorm end to end (information-architecture.md, Brainstorm): a question starts a brainstorm,
// its canvas shows the base query and each part (or its refusal in place), and both views and the
// list pass the probes at every viewport.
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

test.beforeEach(async ({ page }) => {
  const response = await page.request.post('/api/v1/development/sign-in', {
    data: { email: OWNER_EMAIL },
  })
  expect(response.ok()).toBe(true)
})

test('a question grows into a canvas', async ({ page }, testInfo) => {
  await page.goto('/brainstorm')
  await expect(page.getByRole('main')).toBeVisible()
  await page.getByLabel('Prompt').fill(`A lively high street on a ${testInfo.project.name} screen`)
  await page.getByRole('button', { name: /Start brainstorming/ }).click()
  await expect(page).toHaveURL(/\/brainstorm\/[\w-]+/)
  await expect(page.getByRole('heading', { name: /A lively high street/, level: 2 })).toBeVisible()
  // Each part lands or says its refusal in place; the canvas never stays silent.
  await expect(
    page
      .getByRole('heading', { name: 'Pictures of answers' })
      .or(page.locator('.part-refusal'))
      .first(),
  ).toBeVisible()
  await check(page, 'brainstorm-directions', testInfo)
  await page.getByRole('radio', { name: 'Gallery' }).click()
  await expect(page).toHaveURL(/view=gallery/)
  await check(page, 'brainstorm-gallery', testInfo)
  await page.goto('/brainstorm')
  await check(page, 'brainstorm-list', testInfo)
})
