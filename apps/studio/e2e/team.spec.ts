// The invite path end to end (team.md, Members): the owner invites, the link greets, the invited
// person signs in and lands on Home as a member.
import { expect, test } from '@playwright/test'

const OWNER_EMAIL = process.env['STUDIO_E2E_OWNER'] ?? 'owner@studio.test'

test('an invite takes a new member from the link to Home', async ({ page, browser }) => {
  await page.request.post('/api/v1/development/sign-in', { data: { email: OWNER_EMAIL } })
  await page.goto('/settings')
  const email = `e2e-${Date.now()}@studio.test`
  await page.getByLabel('E-mail').fill(email)
  await page.getByRole('button', { name: 'Invite', exact: true }).click()
  const link = (await page.locator('.invite-link-url').textContent()) ?? ''
  expect(link).toMatch(/\/invite\//)
  await expect(page.getByText(email).first()).toBeVisible()

  const guest = await browser.newContext()
  const guestPage = await guest.newPage()
  await guestPage.goto(new URL(link).pathname)
  await expect(guestPage.getByRole('heading', { level: 1 })).toHaveText(`owner invited ${email}`)
  await guestPage.getByRole('button', { name: 'Sign in' }).click()
  await expect(guestPage).toHaveURL(/\/$/)
  await expect(guestPage.getByRole('heading', { name: 'Make your first picture' })).toBeVisible()
  await expect(guestPage.getByRole('link', { name: 'Invite your team' })).toHaveCount(0)
  await guest.close()
})
