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
  await page.goto('/?mode=music')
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
  await page.getByText('Model settings').click()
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
  await page.goto('/?mode=music')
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

/** The parameter each project overrides, so the five widths never meet on one override. */
const OVERRIDES: Readonly<
  Record<string, { key: string; label: string; group: string; value: number; original: number }>
> = {
  desktop: { key: 'cfg_scale', label: 'Guidance', group: 'Audio', value: 3, original: 1 },
  laptop: { key: 'sampling.plan.top_k', label: 'Top k', group: 'Plan', value: 40, original: 30 },
  tablet: { key: 'sampling.abc.top_k', label: 'Top k', group: 'Score', value: 40, original: 30 },
  phone: { key: 'sampling.music.top_k', label: 'Top k', group: 'Music', value: 64, original: 100 },
  small: {
    key: 'sampling.music.window',
    label: 'Penalty window',
    group: 'Music',
    value: 20,
    original: 50,
  },
}

test("a model's parameters show their defaults, and the team's override beside the original", async ({
  page,
}, testInfo) => {
  const models = (await (await page.request.get('/api/v1/music/models')).json()) as {
    models: Array<{ id: string }>
  }
  test.skip(models.models.length === 0, 'no music model is enabled')
  const model = models.models[0]?.id ?? ''
  const chosen = OVERRIDES[testInfo.project.name] ?? OVERRIDES['desktop']
  if (chosen === undefined) throw new Error('no override for this project')
  const url = `/api/v1/generation/models/${model}/parameters/${chosen.key}`
  await page.request.put(url, { data: { value: null, for: 'team' } })

  await page.goto('/?mode=music')
  await page.getByRole('button', { name: 'Options' }).click()
  await page.getByText('Model settings', { exact: true }).click()
  const group = page.getByRole('group', { name: chosen.group })
  const field = group
    .locator('.parameter-field')
    .filter({ has: page.getByLabel(chosen.label, { exact: true }) })
  await expect(field.getByText('default', { exact: true })).toBeVisible()
  await expect(field.getByText(`Default ${chosen.original}`, { exact: true })).toBeVisible()
  await field.scrollIntoViewIfNeeded()
  await check(page, 'music-parameters-default', testInfo)
  await group.screenshot({ path: testInfo.outputPath('music-parameters-default-group.png') })

  // A value typed over the default drops its mark and is made the team's default.
  await field.getByLabel(chosen.label, { exact: true }).fill(String(chosen.value))
  await expect(field.getByText('default', { exact: true })).toHaveCount(0)
  const kept = page.waitForResponse((response) => response.url().endsWith(chosen.key))
  await field
    .getByRole('button', {
      name: `For the team, make default: ${chosen.value} for ${chosen.label}`,
    })
    .click()
  expect((await kept).status()).toBe(200)
  await expect(
    field.getByText(`Default ${chosen.value}, the team's; the model's is ${chosen.original}`),
  ).toBeVisible()
  await expect(field.getByText('default', { exact: true })).toBeVisible()
  await field.scrollIntoViewIfNeeded()
  await check(page, 'music-parameters-overridden', testInfo)
  await group.screenshot({ path: testInfo.outputPath('music-parameters-overridden-group.png') })

  // Reset returns to the model's own.
  await field
    .getByRole('button', { name: `Reset the team's ${chosen.label} to ${chosen.original}` })
    .click()
  await expect(field.getByText(`Default ${chosen.original}`, { exact: true })).toBeVisible()
  const after = (await (await page.request.get(url.replace(`/${chosen.key}`, ''))).json()) as {
    parameters: Array<{ parameter: { key: string }; team: unknown }>
  }
  expect(after.parameters.find((entry) => entry.parameter.key === chosen.key)?.team).toBeNull()
})
