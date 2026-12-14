// Make: Music with a music model end to end (information-architecture.md, Make: Music): the composer discloses
// lyrics and every option, passes the probes open, and a song reaches the queue as a row waiting for a machine.
import { expect, test, type TestInfo, type Page } from '@playwright/test'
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

test('a song is composed with lyrics and options and queued for a machine', async ({
  page,
}, testInfo) => {
  const models = (await (await page.request.get('/api/v1/music/models')).json()) as {
    models: unknown[]
  }
  test.skip(models.models.length === 0, 'no music model is enabled')
  await page.goto('/make?mode=music')
  await expect(page.getByRole('link', { name: 'ACE Music' })).toHaveAttribute(
    'href',
    'https://acemusic.ai',
  )
  await check(page, 'music-composer', testInfo)

  await page.getByLabel('Title', { exact: true }).fill('Neon Water')
  await page.getByRole('button', { name: 'Synth-pop anthem' }).click()
  await expect(page.getByLabel('Lyrics', { exact: true })).toHaveValue(/\[Chorus/)
  await page.getByLabel('Length', { exact: true }).selectOption('60')
  await check(page, 'music-lyrics', testInfo)

  await page.getByRole('button', { name: 'Options' }).click()
  await page.getByLabel('Tempo', { exact: true }).fill('118')
  await page.getByLabel('Key', { exact: true }).selectOption('A major')
  await page.getByText('Sampling').click()
  await check(page, 'music-options', testInfo)

  const answer = page.waitForResponse((response) => response.url().endsWith('/music/generate'))
  await page.getByRole('button', { name: /Make a song/ }).click()
  const response = await answer
  expect(response.status()).toBe(202)
  await expect(page.getByText('Waiting for a machine').first()).toBeVisible()
  await expect(page.locator('.song-title').first()).toHaveText('Neon Water')
  await check(page, 'music-queued', testInfo)
})

test('a loop is asked with a length it can loop', async ({ page }, testInfo) => {
  const models = (await (await page.request.get('/api/v1/music/models')).json()) as {
    models: unknown[]
  }
  test.skip(models.models.length === 0, 'no music model is enabled')
  await page.goto('/make?mode=music')
  await page.getByRole('button', { name: 'Lo-fi study beat' }).click()
  const loopable = page.getByRole('button', { name: 'Loopable' })
  await loopable.click()
  await expect(loopable).toHaveAttribute('aria-pressed', 'true')
  const length = page.getByLabel('Length', { exact: true })
  await expect(length).toHaveValue('30')
  await expect(length.locator('option')).toHaveText(['0:30', '1:00', '1:30', '2:00'])
  await check(page, 'music-loop', testInfo)

  const answer = page.waitForResponse((response) => response.url().endsWith('/music/generate'))
  await page.getByRole('button', { name: /Make a song/ }).click()
  const response = await answer
  expect(response.status()).toBe(202)
  expect(response.request().postDataJSON()).toMatchObject({ loop: true, duration: 30 })
})
