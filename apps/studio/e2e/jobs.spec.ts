// Jobs end to end (information-architecture.md, Jobs; generation-queue.md, "Resolved failures"): resolved failures
// stay hidden until the switch asks for them, the switch and the view keep their state in the address, and the page
// passes the probes at every width either way.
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

test('resolved failures show only behind the switch', async ({ page }, testInfo) => {
  await page.goto('/jobs')
  const toggle = page.getByRole('switch', { name: 'Show resolved failures' })
  await expect(toggle).not.toBeChecked()
  await check(page, 'jobs-hidden', testInfo)

  await toggle.click()
  await expect(page).toHaveURL(/[?&]resolved=true/)
  await expect(page).toHaveURL(/[?&]state=failed/)
  await expect(toggle).toBeChecked()
  await check(page, 'jobs-shown', testInfo)

  await page.reload()
  await expect(page.getByRole('switch', { name: 'Show resolved failures' })).toBeChecked()
  await page.getByRole('switch', { name: 'Show resolved failures' }).click()
  await expect(page).not.toHaveURL(/resolved=/)
})

test('the queue shows by machine, and stays so on a reload', async ({ page }, testInfo) => {
  const created = await page.request.post('/api/v1/generation/jobs/create', {
    data: { model: 'z-image-turbo-q4_k_m.gguf', task: { kind: 'image', prompt: 'a red chip' } },
  })
  expect(created.ok()).toBe(true)
  await page.goto('/jobs')
  await page.getByRole('radio', { name: 'By machine' }).check()
  await expect(page).toHaveURL(/[?&]view=machines/)

  await page.reload()
  const matrix = page.getByRole('region', { name: 'Jobs by machine' })
  await expect(matrix.getByRole('row', { name: /a red chip/u }).first()).toContainText('Waiting')
  await expect(page.getByRole('navigation', { name: 'Pages of jobs' })).toContainText(
    /of [\d,]+ jobs/u,
  )
  await check(page, 'jobs-by-machine', testInfo)
})
