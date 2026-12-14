// The audio player end to end (information-architecture.md, Audio player): a landed song plays in its row, opens its
// scrubber and volume, and the volume is kept for the next visit; probes pass at every viewport.
import { expect, type Page, test, type TestInfo } from '@playwright/test'
import { probePage } from './probes'

const OWNER_EMAIL = process.env['STUDIO_E2E_OWNER'] ?? 'owner@studio.test'

/** Two seconds of a quiet 440 Hz tone as a 16-bit mono WAV. */
const toneWav = (): Buffer => {
  const rate = 8000
  const frames = rate * 2
  const data = Buffer.alloc(frames * 2)
  for (let n = 0; n < frames; n += 1)
    data.writeInt16LE(Math.round(Math.sin((2 * Math.PI * 440 * n) / rate) * 3000), n * 2)
  const header = Buffer.alloc(44)
  header.write('RIFF', 0)
  header.writeUInt32LE(36 + data.length, 4)
  header.write('WAVEfmt ', 8)
  header.writeUInt32LE(16, 16)
  header.writeUInt16LE(1, 20)
  header.writeUInt16LE(1, 22)
  header.writeUInt32LE(rate, 24)
  header.writeUInt32LE(rate * 2, 28)
  header.writeUInt16LE(2, 32)
  header.writeUInt16LE(16, 34)
  header.write('data', 36)
  header.writeUInt32LE(data.length, 40)
  return Buffer.concat([header, data])
}

const song = {
  id: 'song-1',
  prompt: 'Upbeat indie pop, bright female vocal, jangly guitars',
  status: 'done',
  audioUrl: null,
  assetKey: '__prototype__/music/song-1/v1.wav',
  error: null,
  createdAt: new Date().toISOString(),
  model: 'ace-music-v1-flash',
  seed: 41,
  settings: { duration: 60 },
  plan: {
    seed: 41,
    seconds: 59.9,
    plan: { bpm: 120, keyscale: 'D major', timesignature: '4' },
    score: null,
  },
  version: 1,
}

const check = async (page: Page, name: string, testInfo: TestInfo) => {
  const touch = testInfo.project.use.hasTouch ?? false
  const findings = await probePage(page, touch, page.viewportSize()?.width ?? 0)
  await page.screenshot({ path: testInfo.outputPath(`${name}.png`) })
  expect(findings, `${name} probes`).toEqual([])
}

test.beforeEach(async ({ page }) => {
  const response = await page.request.post('/api/v1/development/sign-in', {
    data: { email: OWNER_EMAIL },
  })
  expect(response.ok()).toBe(true)
  await page.route('**/api/v1/music/jobs?**', (route) => route.fulfill({ json: { jobs: [song] } }))
  await page.route('**/api/v1/music/assets/**', (route) =>
    route.fulfill({ body: toneWav(), contentType: 'audio/wav' }),
  )
})

test('a song plays in its row, with a scrubber and the kept volume', async ({ page }, testInfo) => {
  await page.goto('/make?mode=music', { waitUntil: 'networkidle' })
  const play = page.getByRole('button', { name: `Play ${song.prompt}` })
  await play.click()
  await expect(page.getByRole('button', { name: `Pause ${song.prompt}` })).toBeVisible()
  await expect(page.getByText('0:01 / 0:02')).toBeVisible({ timeout: 5000 })
  const volume = page.getByRole('slider', { name: 'Volume' })
  await volume.fill('0.4')
  await expect(volume).toHaveAttribute('aria-valuetext', '40 %')
  await check(page, 'player-playing', testInfo)

  await page.reload({ waitUntil: 'networkidle' })
  await page.getByRole('button', { name: `Play ${song.prompt}` }).click()
  await expect(page.getByRole('slider', { name: 'Volume' })).toHaveAttribute(
    'aria-valuetext',
    '40 %',
  )
  const level = await page
    .locator('audio')
    .first()
    .evaluate((element: HTMLAudioElement) => element.volume)
  expect(level).toBeCloseTo(0.4)
  await page.getByRole('button', { name: `Mute ${song.prompt}` }).click()
  expect(
    await page
      .locator('audio')
      .first()
      .evaluate((element: HTMLAudioElement) => element.muted),
  ).toBe(true)
  await check(page, 'player-muted', testInfo)
})
