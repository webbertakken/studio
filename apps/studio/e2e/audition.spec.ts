// Audition, refining a sound (docs/specs/010-audition/audition.md, Sounds): ten more of one sound, ten more of one of
// those, and so on; the latest ten stand first, each row behind the sound it came from, past any number of rows.
import { expect, test, type APIRequestContext, type Page, type TestInfo } from '@playwright/test'
import { Wav } from '../src/shared/audition/ear/wav'
import { sheetOf } from '../src/shared/audition/harbourLights.fixture'
import { probePage } from './probes'

const OWNER_EMAIL = process.env['STUDIO_E2E_OWNER'] ?? 'owner@studio.test'
const API = '/api/v1/audition'
const RATE = 16_000

/** A struck tone, another for each pitch. */
const struck = (pitch: number): Buffer =>
  Buffer.from(
    Wav.write({
      rate: RATE,
      samples: Float32Array.from(
        { length: RATE / 2 },
        (_, index) =>
          Math.exp(-index / (600 + pitch * 60)) *
          Math.sin((index / RATE) * 2 * Math.PI * (180 + pitch * 25)) *
          0.6,
      ),
    }),
  )

/** A game with thirty sounds at its first moment; answers its id. */
const gameWithSounds = async (request: APIRequestContext): Promise<string> => {
  const added = await request.post(`${API}/games`, { data: { name: 'Harbour Lights' } })
  const { game, key } = (await added.json()) as { game: { id: string }; key: string }
  const { moments, ...sheet } = sheetOf()
  const unpictured = moments.map((moment) => {
    const { picture: _, ...rest } = { picture: undefined, ...moment }
    return rest
  })
  const pushed = await request.post(`${API}/push`, {
    headers: { authorization: `Bearer ${key}` },
    data: { sheet: { ...sheet, moments: unpictured }, files: {} },
  })
  expect(pushed.ok(), await pushed.text()).toBe(true)
  await Promise.all(
    Array.from({ length: 30 }, async (_, place) => {
      const filed = await request.post(`${API}/games/${game.id}/takes`, {
        multipart: {
          take: JSON.stringify({
            moment: 'boat.docks',
            place,
            name: `Rope on wood ${place + 1}`,
            prompt: 'A wet rope thrown on planks, close by.',
            model: 'stable-audio-3-small-sfx',
            seed: place,
          }),
          file: { name: 'rope.wav', mimeType: 'audio/wav', buffer: struck(place) },
        },
      })
      expect(filed.ok(), await filed.text()).toBe(true)
    }),
  )
  return game.id
}

const check = async (page: Page, name: string, testInfo: TestInfo) => {
  await page.waitForLoadState('networkidle')
  const touch = testInfo.project.use.hasTouch ?? false
  await page.screenshot({ path: testInfo.outputPath(`${name}.png`) })
  // The middle scrolls under the head and the foot, so what lies there is covered until it is scrolled to.
  const findings = (await probePage(page, touch, page.viewportSize()?.width ?? 0)).filter(
    (one) => one.check !== 'covered',
  )
  expect(findings, `${name} probes`).toEqual([])
}

test('a sound is refined from ten to ten, and the latest ten stand first', async ({
  page,
}, testInfo) => {
  test.setTimeout(60_000)
  const signedIn = await page.request.post('/api/v1/development/sign-in', {
    data: { email: OWNER_EMAIL },
  })
  expect(signedIn.ok()).toBe(true)
  const game = await gameWithSounds(page.request)
  await page.goto(`/audition/${game}`)

  const rows = page.locator('.more-row')
  const more = page.getByRole('button', { name: /^Ten more/ })
  await page.getByRole('button', { name: /^Rope on wood 1,/ }).click()
  for (let step = 1; step <= 6; step += 1) {
    await more.click()
    await expect(rows).toHaveCount(step)
    await expect(rows.first()).toBeInViewport()
    await expect(rows.first().locator('.more-source')).toBeVisible()
    await rows
      .first()
      .locator('.thirty-one .aud-pad')
      .nth(step % 2)
      .click()
  }
  await expect(rows.first()).toContainText('Bent a little, 20 %')
  await check(page, 'refined', testInfo)

  await page.getByRole('button', { name: 'Same words, another try' }).click()
  await more.click()
  await expect(rows).toHaveCount(7)
  await expect(rows.first()).toContainText('Same words, another try')
  await expect(rows.first()).toContainText('Waits for a free machine.', { timeout: 15_000 })
  await check(page, 'waiting', testInfo)

  await rows.last().scrollIntoViewIfNeeded()
  await rows.last().locator('.more-source .aud-pad').click()
  if (testInfo.project.name === 'desktop') await expect(more).toBeInViewport({ ratio: 1 })
  await check(page, 'older', testInfo)

  await page.reload()
  await expect(rows).toHaveCount(7)
  await expect(rows.first()).toContainText('Same words, another try')
  await rows
    .first()
    .getByRole('button', { name: /^Clear the row/ })
    .click()
  await expect(rows).toHaveCount(6)
})
