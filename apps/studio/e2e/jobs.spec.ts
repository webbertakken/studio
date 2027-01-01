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

test('the queue shows by machine, and a list stays one on a reload', async ({ page }, testInfo) => {
  const created = await page.request.post('/api/v1/generation/jobs/create', {
    data: { model: 'z-image-turbo-q4_k_m.gguf', task: { kind: 'image', prompt: 'a red chip' } },
  })
  expect(created.ok()).toBe(true)
  await page.goto('/jobs')
  const matrix = page.getByRole('region', { name: 'Jobs by machine' })
  await expect(matrix.getByRole('row', { name: /a red chip/u }).first()).toContainText('Waiting')
  await check(page, 'jobs-by-machine', testInfo)

  await page.getByRole('radio', { name: 'List' }).check()
  await expect(page).toHaveURL(/[?&]view=list/)
  await page.reload()
  await expect(page.getByRole('radio', { name: 'List' })).toBeChecked()
  await expect(matrix).toHaveCount(0)
  await check(page, 'jobs-list', testInfo)
})

test('older jobs join as the page is scrolled, once each', async ({ page }, testInfo) => {
  const at = (index: number) => new Date(Date.UTC(2026, 11, 20) - index * 60_000).toISOString()
  const jobs = Array.from({ length: 250 }, (_, index) => ({
    id: `job-${index}`,
    isPrivate: false,
    gameId: 'adhoc',
    kind: 'image',
    model: 'z-image-turbo',
    vramGbEstimate: 8,
    status: 'done',
    attempts: 1,
    retryAt: null,
    claimedBy: null,
    lastWorkerId: null,
    claimedAt: null,
    startedAt: at(index),
    completedAt: at(index),
    updatedAt: at(index),
    lastError: null,
    prompt: `Lantern ${index}`,
    progress: null,
    resultPath: null,
    resolvedAt: null,
    resolvedBy: null,
    resolution: null,
  }))
  const offsets: number[] = []
  await page.route('**/api/v1/generation/jobs/all?*', (route) => {
    const offset = Number(new URL(route.request().url()).searchParams.get('offset') ?? 0)
    if (offset > 0) offsets.push(offset)
    return route.fulfill({ json: { jobs: jobs.slice(offset, offset + 100) } })
  })
  await page.route('**/api/v1/generation/jobs/counts*', (route) =>
    route.fulfill({
      json: { counts: [{ gameId: 'adhoc', status: 'done', lastWorkerId: null, jobs: 250 }] },
    }),
  )
  await page.goto('/jobs')
  const rows = page.getByRole('region', { name: 'Jobs by machine' }).getByRole('row')
  await expect(rows).toHaveCount(101)
  for (const count of [201, 251]) {
    await page.evaluate(() => window.scrollTo(0, document.body.scrollHeight))
    await expect(rows).toHaveCount(count)
  }
  expect(offsets).toEqual([100, 200])
  await expect(page.getByRole('button', { name: 'Show more' })).toHaveCount(0)
  await expect(rows.last()).toContainText('Lantern 249')
  await check(page, 'jobs-grown', testInfo)
})
