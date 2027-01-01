import { expect, type Page, test, type TestInfo } from '@playwright/test'
// The benchmarks from the push of an agent to the case an owner opens: of the judges (audio-judges.md, Benchmark), with six
// judges of "Harbour Lights", and of picture models (picture-benchmark.md), with four of them. None was ever measured. Each
// screen passes the probes at five widths.
import { createHash } from 'node:crypto'
import { Wav } from '../src/shared/audition/ear/wav'
import { harbourBenchmark } from '../src/shared/listening/judgeBenchmark.fixture'
import { bringHarbourPictures } from './harbourPictures'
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

const signIn = async (page: Page) => {
  const signedIn = await page.request.post('/api/v1/development/sign-in', {
    data: { email: OWNER_EMAIL },
  })
  expect(signedIn.ok()).toBe(true)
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
  await signIn(page)
  await push(page)

  await page.goto('/models')
  await page.getByRole('link', { name: 'How well the judges hear' }).click()
  await expect(page).toHaveURL(/\/benchmarks\?for=sound$/u)
  await page.goto('/models/benchmarks')
  await expect(page).toHaveURL(/\/benchmarks\?for=sound$/u)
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

test('two picture models stand beside the original, and a check behind a number opens', async ({
  page,
}, testInfo) => {
  await signIn(page)
  await page.goto('/benchmarks')
  await bringHarbourPictures(page)
  await page.reload()

  const first = page.getByRole('listitem').filter({ hasText: 'The quay at low tide' })
  await expect(first.getByRole('img', { name: 'Petrel on The quay at low tide' })).toBeVisible()
  await check(page, 'pictures', testInfo)

  await first.getByRole('button', { name: 'Zoom in on Petrel on The quay at low tide' }).click()
  await expect(first.getByRole('button', { name: 'Zoom out', exact: true })).toBeVisible()
  await first.getByRole('button', { name: 'Zoom out', exact: true }).click()

  const word = first.getByRole('group', { name: 'Your word on Petrel on The quay at low tide' })
  await word.getByRole('button', { name: 'Good', exact: true }).click()
  await word.getByRole('button', { name: /note$/ }).click()
  await word.getByRole('textbox').fill('The smear is only to be seen when it is zoomed four times')
  await check(page, 'pictures-note', testInfo)
  await word.getByRole('textbox').press('Enter')
  await expect(word.getByRole('button', { name: 'Change the note' })).toBeVisible()
  await page.reload()
  const isGood = word.getByRole('button', { name: 'Good', exact: true, pressed: true })
  await expect(isGood).toBeVisible()
  await expect(first.getByText('The smear is only to be seen')).toBeVisible()
  await check(page, 'pictures-judged', testInfo)
  await word.getByRole('button', { name: 'Good', exact: true }).click()
  await expect(isGood).toHaveCount(0)

  await first.getByRole('button', { name: '2 of 3 checks' }).first().click()
  const dialog = page.getByRole('dialog')
  await expect(dialog.getByRole('heading', { name: '2. no lantern, plain wall' })).toBeVisible()
  await check(page, 'pictures-check', testInfo)
  await page.keyboard.press('ArrowRight')
  await expect(dialog.getByRole('heading', { name: 'The rest stays in its place' })).toBeVisible()
  await page.keyboard.press('Escape')
  await expect(dialog).toHaveCount(0)

  await page
    .getByLabel('The other model')
    .selectOption({ value: 'cormorant-of-the-outer-skerries' })
  await expect(page).toHaveURL(/other=cormorant/)
  await page.getByText('All numbers').click()
  await page.getByText(/^Why Petrel is recommended$/).click()
  await check(page, 'pictures-longest', testInfo)

  await page.evaluate(() => scrollTo(0, 0))
  await page.getByRole('radio', { name: 'Make' }).click({ force: true })
  await expect(page).toHaveURL(/bench=generate/)
  await expect(page.getByText('The whole prompt').first()).toBeVisible()
  await check(page, 'pictures-made', testInfo)
})
