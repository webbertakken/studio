import { expect, type Page, test, type TestInfo } from '@playwright/test'
// The benchmark of the judges (audio-judges.md, Benchmark) from the push of an agent to the case an owner hears, with
// six judges of "Harbour Lights", which were never measured. Each screen passes the probes at five widths.
import { createHash } from 'node:crypto'
import { Wav } from '../src/shared/audition/ear/wav'
import { harbourBenchmark } from '../src/shared/listening/judgeBenchmark.fixture'
import { probePage } from './probes'

const OWNER_EMAIL = process.env['STUDIO_E2E_OWNER'] ?? 'owner@studio.test'
const API = '/api/v1/generation/judge-benchmark'
const RATE = 16_000

/** A tone that dies away. */
const tone = (pitch: number): Buffer =>
  Buffer.from(
    Wav.write({
      rate: RATE,
      samples: Float32Array.from(
        { length: RATE / 2 },
        (_, at) => 0.4 * Math.exp((-at * 8) / RATE) * Math.sin((at * pitch * 2 * Math.PI) / RATE),
      ),
    }),
  )

const push = async (page: Page) => {
  const takes = [220, 277, 330].map((pitch) => {
    const data = tone(pitch)
    return { file: `${createHash('sha256').update(data).digest('hex')}.wav`, data }
  })
  for (const { file, data } of takes) {
    const put = await page.request.put(`${API}/takes/${file}`, { data })
    expect(put.ok(), await put.text()).toBe(true)
  }
  const files = takes.map(({ file }) => file)
  const pushed = await page.request.put(API, { data: harbourBenchmark({ judges: 6, files }) })
  expect(pushed.ok(), await pushed.text()).toBe(true)
}

const check = async (page: Page, name: string, testInfo: TestInfo) => {
  await page.waitForLoadState('networkidle')
  await page.evaluate(() => document.fonts.ready)
  await page.screenshot({ path: testInfo.outputPath(`${name}.png`), fullPage: true })
  const touch = testInfo.project.use.hasTouch ?? false
  const findings = await probePage(page, touch, page.viewportSize()?.width ?? 0)
  expect(findings, `${name} probes`).toEqual([])
}

test('six judges stand side by side, and a case behind a number is heard', async ({
  page,
}, testInfo) => {
  const signedIn = await page.request.post('/api/v1/development/sign-in', {
    data: { email: OWNER_EMAIL },
  })
  expect(signedIn.ok()).toBe(true)
  await push(page)

  await page.goto('/models')
  await page.getByRole('link', { name: 'How well the judges hear' }).click()
  await expect(page).toHaveURL(/\/benchmarks$/u)
  await page.goto('/models/benchmarks')
  await expect(page).toHaveURL(/\/benchmarks$/u)
  const menu = page.getByRole('navigation', { name: 'Main' })
  if ((page.viewportSize()?.width ?? 0) > 760)
    await expect(menu.getByRole('link', { name: 'Benchmarks' })).toHaveAttribute(
      'aria-current',
      'page',
    )
  await expect(page.getByText('6 to 8 right of 10.')).toBeVisible()
  await expect(page.getByText('Keeper').first()).toBeVisible()
  await expect(page.getByRole('button', { name: /^Let .+ listen to sounds$/ })).toBeVisible()
  await check(page, 'benchmarks', testInfo)

  // The second judge at the right words.
  await page
    .getByRole('button', { name: /^8 to 10 of 10/ })
    .nth(1)
    .click()
  await expect(page).toHaveURL(/test=wrong-words&judge=gull/)
  const cases = page.getByRole('region', { name: 'The right words: what Gull made of each case' })
  await cases
    .getByRole('button', { name: /A boat docks/ })
    .first()
    .click()
  const play = cases.getByRole('button', { name: 'Play take 1' })
  await play.click()
  await expect(cases.getByText(/0:0\d \/ 0:0\d/)).toBeVisible()
  await expect(cases.getByText('Cannot play')).toHaveCount(0)
  await check(page, 'benchmarks-case', testInfo)

  await page.goBack()
  await expect(cases).toHaveCount(0)
})
