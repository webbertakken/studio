// Whoever moves by keyboard keeps their place (information-architecture.md, What a press does): a row that leaves hands
// the focus to the next, a press that fails can be tried again with Enter, and a link hands it to the page that opens.
import { expect, type Page, test } from '@playwright/test'

const OWNER_EMAIL = process.env['STUDIO_E2E_OWNER'] ?? 'owner@studio.test'

test.beforeEach(async ({ page }) => {
  const response = await page.request.post('/api/v1/development/sign-in', {
    data: { email: OWNER_EMAIL },
  })
  expect(response.ok()).toBe(true)
})

/** Two invites of this test alone, next to each other; answers their rows. */
const twoInvites = async (
  page: Page,
  testInfo: { readonly project: { readonly name: string } },
) => {
  const mark = `${testInfo.project.name}-${Date.now()}`
  for (const name of ['anna', 'bo'])
    await page.request.post('/api/v1/invites', {
      data: { email: `${mark}-${name}@studio.test`, role: 'member' },
    })
  await page.goto('/settings')
  const rows = page.getByRole('listitem').filter({ hasText: mark })
  await expect(rows).toHaveCount(2)
  return { rows, first: rows.first().getByRole('button'), second: rows.last() }
}

test('a row that leaves hands the focus to the next, and Enter does nothing there', async ({
  page,
}, testInfo) => {
  const { rows, first, second } = await twoInvites(page, testInfo)
  await first.focus()
  await page.keyboard.press('Enter')
  await expect(rows).toHaveCount(1)
  await expect(second).toBeFocused()

  await page.keyboard.press('Enter')
  await page.keyboard.press('Tab')
  await expect(second.getByRole('button')).toBeFocused()
  await page.keyboard.press('Enter')
  await expect(rows).toHaveCount(0)
})

test('Enter tries a press again that failed', async ({ page }, testInfo) => {
  const { rows, first } = await twoInvites(page, testInfo)
  const invites = '**/api/v1/invites/*'
  await page.route(invites, (route) => route.abort())
  await first.focus()
  await page.keyboard.press('Enter')
  await expect(rows.first().getByRole('alert')).toBeVisible()
  await expect(first).toBeFocused()

  await page.unroute(invites)
  await page.keyboard.press('Enter')
  await expect(rows).toHaveCount(1)
})

test('a link hands the focus to the heading of the page that opens', async ({ page }) => {
  await page.goto('/settings')
  await page.getByRole('main').getByRole('link', { name: 'Keys and caps' }).focus()
  await page.keyboard.press('Enter')
  await expect(page.getByRole('heading', { level: 1, name: 'Keys and caps' })).toBeFocused()
})
