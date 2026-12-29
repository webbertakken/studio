// The audio players end to end (information-architecture.md, Audio player): a song plays in the player at the bottom,
// the next follows with Autoplay, and it keeps playing on another page; a sound effect plays where it is listed. Probes
// pass at every viewport.
import { expect, type Page, test, type TestInfo } from '@playwright/test'
import { probePage } from './probes'

const OWNER_EMAIL = process.env['STUDIO_E2E_OWNER'] ?? 'owner@studio.test'

/** `seconds` of a quiet tone as a 16-bit mono WAV. */
const toneWav = (seconds: number, hz: number): Buffer => {
  const rate = 8000
  const frames = rate * seconds
  const data = Buffer.alloc(frames * 2)
  for (let n = 0; n < frames; n += 1)
    data.writeInt16LE(Math.round(Math.sin((2 * Math.PI * hz * n) / rate) * 3000), n * 2)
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

const song = (id: string, prompt: string, title: string) => ({
  id,
  prompt,
  title,
  take: null,
  coverPath: null,
  coverWaiting: false,
  status: 'done',
  audioUrl: null,
  assetKey: `__prototype__/music/${id}/v1.wav`,
  error: null,
  createdAt: new Date().toISOString(),
  model: 'ace-music-v1-flash',
  seed: 41,
  settings: { duration: 60 },
  plan: {
    seed: 41,
    seconds: 2,
    plan: { bpm: 120, keyscale: 'D major', timesignature: '4' },
    score: null,
  },
  version: 1,
})

const songs = [
  song('one', 'Upbeat indie pop, bright female vocal, jangly guitars', 'Golden Harbour Nights'),
  song('two', 'Warm lo-fi hip hop, dusty piano chords', 'Dusty Piano Rain'),
]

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
  await page.route('**/api/v1/music/jobs?**', (route) => route.fulfill({ json: { jobs: songs } }))
  await page.route('**/api/v1/music/assets/**', (route) =>
    route.fulfill({ body: toneWav(2, 440), contentType: 'audio/wav' }),
  )
})

test('songs play in order in the player at the bottom', async ({ page }, testInfo) => {
  await page.goto('/make?mode=music', { waitUntil: 'networkidle' })
  const bar = page.getByRole('region', { name: 'Now playing' })
  await expect(bar).toHaveCount(0)
  await expect(page.locator('li:has(.song-title) audio')).toHaveCount(0)
  await page.getByRole('button', { name: `Play ${songs[0]?.title}` }).click()
  await expect(bar).toBeVisible()
  await expect(bar.getByText(songs[0]?.title ?? '')).toBeVisible()
  await expect(bar.getByText('120 BPM')).toBeVisible()
  await expect(page.getByRole('button', { name: `Pause ${songs[0]?.title}` }).first()).toBeVisible()
  await check(page, 'bar-playing', testInfo)

  // Two seconds later the first ends and the second follows.
  await expect(bar.getByText(songs[1]?.title ?? '')).toBeVisible({ timeout: 6000 })
  await expect(bar.getByRole('button', { name: `Pause ${songs[1]?.title}` })).toBeVisible()

  // Autoplay off: the second ends and stays.
  await bar.getByRole('button', { name: 'Autoplay' }).click()
  await expect(bar.getByRole('button', { name: 'Autoplay' })).toHaveAttribute(
    'aria-pressed',
    'false',
  )
  await expect(bar.getByRole('button', { name: `Play ${songs[1]?.title}` })).toBeVisible({
    timeout: 6000,
  })
  await check(page, 'bar-stopped', testInfo)

  // It keeps playing on another page.
  await bar.getByRole('button', { name: `Play ${songs[1]?.title}` }).click()
  await page.getByRole('link', { name: 'Home' }).first().click()
  await expect(page).toHaveURL(/\/$|\/home/)
  await expect(bar).toBeVisible()
  await check(page, 'bar-home', testInfo)

  // Autoplay is kept for the next visit.
  await page.reload({ waitUntil: 'networkidle' })
  await page.goto('/make?mode=music', { waitUntil: 'networkidle' })
  await page.getByRole('button', { name: `Play ${songs[0]?.title}` }).click()
  await expect(bar.getByRole('button', { name: 'Autoplay' })).toHaveAttribute(
    'aria-pressed',
    'false',
  )
  await bar.getByRole('button', { name: 'Close the player' }).click()
  await expect(bar).toHaveCount(0)
})

test('a sound effect plays where it is listed', async ({ page }) => {
  const sound = {
    id: 'snd',
    game: '__prototype__',
    prompt: 'a coin landing on a wooden table',
    duration: 2,
    status: 'done',
    assetKey: '__prototype__/sound/snd/v1.wav',
    audioUrl: null,
    error: null,
    createdAt: new Date().toISOString(),
    updatedAt: new Date().toISOString(),
    createdBy: 'u',
    model: 'stable-audio-3-small-sfx',
    seed: 1,
    loop: false,
    version: 1,
  }
  await page.route('**/api/v1/sfx/jobs?**', (route) => route.fulfill({ json: { jobs: [sound] } }))
  await page.route('**/api/v1/sfx/assets/**', (route) =>
    route.fulfill({ body: toneWav(2, 660), contentType: 'audio/wav' }),
  )
  const modes = (await (await page.request.get('/api/v1/playground/modes')).json()) as {
    ready: string[]
  }
  test.skip(!modes.ready.includes('sound'), 'Sound cannot run here')
  await page.goto('/make?mode=sound', { waitUntil: 'networkidle' })
  await page.getByRole('button', { name: `Play ${sound.prompt}` }).click()
  await expect(page.getByRole('slider', { name: `Position in ${sound.prompt}` })).toBeVisible()
  await expect(page.getByRole('region', { name: 'Now playing' })).toHaveCount(0)
})
