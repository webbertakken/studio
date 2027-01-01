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
  await page.goto('/jobs?view=list')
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

test('the queue shows as lines over the machines, and a list stays one on a reload', async ({
  page,
}, testInfo) => {
  const words = `a red chip ${Date.now()}`
  const created = await page.request.post('/api/v1/generation/jobs/create', {
    data: { model: 'z-image-turbo-q4_k_m.gguf', task: { kind: 'image', prompt: words } },
  })
  expect(created.ok()).toBe(true)
  await page.goto('/jobs')
  const view = (name: string) => page.getByRole('radio', { name })
  await expect(view('By machine')).toBeChecked()
  await expect(page.getByText(/runs? waits?$/u)).toBeVisible()
  await check(page, 'jobs-by-machine', testInfo)

  await view('List').check()
  await expect(page).toHaveURL(/[?&]view=list/)
  await expect(view('List')).toBeFocused()
  await page.reload()
  await expect(view('List')).toBeChecked()
  await expect(page.getByRole('list', { name: 'Runs' }).getByText(words)).toBeVisible()
  await check(page, 'jobs-list', testInfo)

  await view('By machine').check()
  await expect(page).toHaveURL(/\/jobs$/)
})

test('the board fills a column with what its machine ran, and fits every width', async ({
  page,
}, testInfo) => {
  const now = Date.UTC(2027, 0, 2, 12)
  const ago = (minutes: number) => new Date(now - minutes * 60_000).toISOString()
  const names = ['Attic', 'Desk', 'Guest', 'Laptop']
  const run = (index: number, machine: number) => ({
    id: `r-${machine}-${index}`,
    isPrivate: false,
    gameId: 'adhoc',
    kind: 'image',
    model: 'z-image-turbo',
    prompt: `Lantern ${index}`,
    lent: null,
    machineId: `w${machine}`,
    state: index === 0 ? 'running' : 'done',
    startedAt: ago(index * 10 + 9),
    endedAt: index === 0 ? null : ago(index * 10),
    progress: null,
    lastError: null,
  })
  await page.route('**/api/v1/generation/jobs/board', (route) =>
    route.fulfill({
      json: {
        now: ago(0),
        runs: names.flatMap((_, machine) => [0, 1, 2, 3, 4].map((index) => run(index, machine))),
        next: [{ ...run(9, 0), prompt: 'The next lantern' }],
        waiting: 1,
      },
    }),
  )
  await page.route('**/api/v1/generation/workers', (route) =>
    route.fulfill({
      json: {
        workers: names.map((machineName, index) => ({
          id: `w${index}`,
          machineName,
          username: 'x',
          agentVersion: '0.0.0',
          engine: 'fake',
          vramTotalGb: 24,
          vramThresholdGb: 20,
          autoEnabled: true,
          autoStart: true,
          supportedModels: [],
          status: 'online',
          lastHeartbeatAt: ago(0),
          registeredAt: ago(99),
          currentJobId: null,
          freshnessSeconds: 1,
        })),
      },
    }),
  )
  await page.goto('/jobs')

  await expect(page.getByText('4 of 4 machines are busy')).toBeVisible()
  await expect(page.getByRole('list', { name: 'Next' })).toHaveText('The next lantern')
  const desk = page.getByRole('region', { name: 'Desk' })
  await expect(desk.getByRole('listitem')).toHaveCount(5)
  const [first, second] = await Promise.all(
    [0, 1].map((index) => desk.getByRole('listitem').nth(index).boundingBox()),
  )
  expect(second?.y).toBeGreaterThan((first?.y ?? 0) + (first?.height ?? 0))
  await expect(page.getByRole('region', { name: 'Laptop' })).toBeInViewport({ ratio: 0.1 })
  await check(page, 'jobs-board', testInfo)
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
    lent: null,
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
  await page.goto('/jobs?view=list')
  const rows = page.getByRole('list', { name: 'Runs' }).locator(':scope > li')
  await expect(rows).toHaveCount(100)
  for (const count of [200, 250]) {
    await page.evaluate(() => window.scrollTo(0, document.body.scrollHeight))
    await expect(rows).toHaveCount(count)
  }
  expect(offsets).toEqual([100, 200])
  await expect(page.getByRole('button', { name: 'Show more' })).toHaveCount(0)
  await expect(rows.last()).toContainText('Lantern 249')
  await check(page, 'jobs-grown', testInfo)
})
