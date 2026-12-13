// An agent's sign-in end to end (team.md, Agents): the CLI asks for a code, the owner follows its
// link and lets it in, and the page says the agent is in rather than asking for the sign-in again.
import { expect, test } from '@playwright/test'

const OWNER_EMAIL = process.env['STUDIO_E2E_OWNER'] ?? 'owner@studio.test'

test('letting a linked code in says the agent is in', async ({ page }) => {
  const started = await page.request.post('/api/v1/agents/logins', { data: { label: 'e2e-cli' } })
  expect(started.status()).toBe(201)
  const { userCode } = (await started.json()) as { userCode: string }

  await page.request.post('/api/v1/development/sign-in', { data: { email: OWNER_EMAIL } })
  await page.goto(`/agents?code=${userCode}`)
  await page.getByRole('button', { name: 'Let it in' }).first().click()

  await expect(page.getByText(`Code ${userCode} is let in`)).toBeVisible()
  await expect(page.getByText(/Run the sign-in again/)).toHaveCount(0)
  await page.screenshot({ path: 'test-results/agents-let-in.png' })
})
