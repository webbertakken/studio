// Explore end to end (information-architecture.md, Explore): pictures made on a fake worker stand on the wall as one
// stack; a work opens beside the wall, which stays where it is; its words start a picture in Make; and the page passes
// the probes at every viewport.
import { expect, type Page, test, type TestInfo } from '@playwright/test'
import { fakeWorkerStudio, solidPng } from '../scripts/fakeWorkerWire.ts'
import { probePage } from './probes'

const OWNER_EMAIL = process.env['STUDIO_E2E_OWNER'] ?? 'owner@studio.test'
const MADE_TOGETHER = 3

const PICTURE = { bytes: solidPng(64, [51, 170, 119]), contentType: 'image/png', ext: 'png' }

/** How many works the library finds by `words`. */
const listed = async (page: Page, words: string): Promise<number> => {
  const answer = await page.request.get(`/api/v1/library/items?words=${encodeURIComponent(words)}`)
  return ((await answer.json()) as { items: unknown[] }).items.length
}

const check = async (page: Page, name: string, testInfo: TestInfo) => {
  await page.waitForLoadState('networkidle')
  const touch = testInfo.project.use.hasTouch ?? false
  const findings = await probePage(page, touch, page.viewportSize()?.width ?? 0)
  await page.screenshot({ path: testInfo.outputPath(`${name}.png`) })
  expect(findings, `${name} probes`).toEqual([])
}

const wallOf = (page: Page) => page.getByRole('list', { name: 'Everyone’s work' })

/** Where every tile stands on the screen. */
const places = (page: Page) =>
  wallOf(page)
    .getByRole('listitem')
    .evaluateAll((tiles) =>
      tiles.map((tile) => {
        const { x, y, width, height } = tile.getBoundingClientRect()
        return [x, y, width, height].map(Math.round).join(' ')
      }),
    )

test.beforeEach(async ({ page }) => {
  await page.request.post('/api/v1/development/sign-in', { data: { email: OWNER_EMAIL } })
})

test('a run of alike pictures is one stack, opened without moving the wall', async ({
  page,
}, testInfo) => {
  test.skip(testInfo.project.name !== 'desktop', 'one viewport is enough for the flow')
  const studio = fakeWorkerStudio(new URL(testInfo.project.use.baseURL ?? '').origin)
  const worker = await studio.register(await studio.ownerCookie(OWNER_EMAIL))
  const socket = await studio.connect(worker.workerId, worker.authToken)
  const subject = `Lantern ${Date.now()}`
  const prompt = `${subject} hung over water, seen from below`
  try {
    for (let made = 0; made < MADE_TOGETHER; made += 1) {
      const started = await page.request.post('/api/v1/playground/images/generate', {
        data: { prompt },
      })
      expect(started.ok(), await started.text()).toBe(true)
      // A local studio may still hold jobs queued before: each is completed in turn until this one is in the library.
      while ((await listed(page, subject)) <= made) {
        const jobId = await socket.nextOffer()
        socket.send({ type: 'accept', jobId })
        await studio.completeWith(worker, jobId, PICTURE, prompt)
        socket.send({ type: 'readyForMore' })
      }
    }
  } finally {
    socket.stop()
  }

  await page.goto('/explore')
  const stack = wallOf(page).getByRole('link', { name: new RegExp(subject, 'u') })
  await expect(stack).toHaveCount(1)
  await expect(stack).toContainText(`${MADE_TOGETHER} works`)

  const before = await places(page)
  await stack.click()
  const panel = page.getByRole('dialog', { name: new RegExp(subject, 'u') })
  const together = panel.getByRole('list', { name: `${MADE_TOGETHER} works made together` })
  await expect(together.getByRole('link')).toHaveCount(MADE_TOGETHER)
  expect(await places(page)).toEqual(before)
  await together.getByRole('link').last().click()
  await expect(together.getByRole('link').last()).toHaveAttribute('aria-current', 'page')
  await check(page, 'explore-open', testInfo)

  await page.keyboard.press('Escape')
  await expect(panel).toHaveCount(0)
  await expect(stack).toBeFocused()
  expect(await places(page)).toEqual(before)

  await stack.click()
  await panel.getByRole('link', { name: 'Make one like this' }).click()
  await expect(page.getByLabel('Prompt', { exact: true })).toHaveValue(prompt)
  await expect(page.getByRole('button', { name: /^Make a picture/u })).toBeEnabled()

  // Home shows the newest works of the team, each leading to its place on the wall.
  await page.goto('/')
  await page
    .getByRole('region', { name: 'New from the team' })
    .getByRole('link', { name: new RegExp(subject, 'u') })
    .click()
  await expect(page).toHaveURL(/\/explore\?item=/u)
  await expect(panel).toBeVisible()
})

test('explore passes the probes', async ({ page }, testInfo) => {
  await page.goto('/explore')
  await expect(page.getByRole('radio', { name: 'Everyone' })).toBeChecked()
  await check(page, 'explore', testInfo)
  await page.goto('/explore?kind=drawing&words=nothing+is+called+this')
  await expect(page.getByText('Nothing matches. Clear the search to see everything.')).toBeVisible()
  await check(page, 'explore-empty', testInfo)
})
