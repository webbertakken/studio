// Every screen, at every viewport, passes the probes (visual-language.md, Accessibility) and has
// its picture taken for review. Signed-in screens use Sign in for development.
import { expect, type Page, test, type TestInfo } from '@playwright/test'
import { probePage } from './probes'

const OWNER_EMAIL = process.env['STUDIO_E2E_OWNER'] ?? 'owner@studio.test'

const settle = async (page: Page) => {
  await page.waitForLoadState('networkidle')
  await page.evaluate(async () => {
    await document.fonts.ready
    window.scrollTo(0, 0)
  })
}

const check = async (page: Page, name: string, testInfo: TestInfo) => {
  await settle(page)
  const viewport = page.viewportSize()
  const touch = testInfo.project.use.hasTouch ?? false
  const findings = await probePage(page, touch, viewport?.width ?? 0)
  await page.screenshot({ path: testInfo.outputPath(`${name}.png`) })
  expect(findings, `${name} probes`).toEqual([])
}

test.describe('signed out', () => {
  test('sign-in', async ({ page }, testInfo) => {
    await page.goto('/')
    await expect(page).toHaveURL(/\/sign-in$/)
    await check(page, 'sign-in', testInfo)
  })

  test('sign-in refused', async ({ page }, testInfo) => {
    await page.goto('/sign-in?error=NOT_INVITED')
    await expect(page.getByRole('heading', { level: 1 })).toContainText('not invited')
    await check(page, 'sign-in-refused', testInfo)
  })

  test('an unknown invite link', async ({ page }, testInfo) => {
    await page.goto('/invite/not-a-token')
    await expect(page.getByRole('heading', { level: 1 })).toContainText('not valid')
    await check(page, 'invite-unknown', testInfo)
  })
})

test.describe('signed in', () => {
  test('More stays current on the pages it holds', async ({ page, viewport }) => {
    test.skip((viewport?.width ?? 0) > 760, 'the bottom bar shows below 760 px')
    await page.goto('/settings')
    await expect(
      page.getByRole('navigation', { name: 'Main' }).getByRole('link', { name: 'More' }),
    ).toHaveAttribute('aria-current', 'page')
  })

  test.beforeEach(async ({ page }) => {
    const response = await page.request.post('/api/v1/development/sign-in', {
      data: { email: OWNER_EMAIL },
    })
    expect(response.ok()).toBe(true)
  })

  for (const [path, name] of [
    ['/', 'home'],
    ['/settings', 'settings'],
    ['/more', 'more'],
  ] as const) {
    test(name, async ({ page }, testInfo) => {
      await page.goto(path)
      await expect(page.getByRole('main')).toBeVisible()
      await check(page, name, testInfo)
    })
  }
})
