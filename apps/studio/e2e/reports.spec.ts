// Reports (docs/specs/012-reports/reports.md), the whole way round: a game's page is reported with its picture and all that
// goes along, Reflex takes it, an answer comes back and is marked, read and rated. Then the ways in from a dialog and from a
// page that broke, and a report that waits on the device. It needs a Reflex to answer: `yarn workspace @studio/app
// fake-reflex`, and its two settings of .dev.vars.example; else it skips.
import { expect, type Page, test, type TestInfo } from '@playwright/test'
import { harbourGame } from './harbourGame'
import { probePage } from './probes'

const OWNER_EMAIL = process.env['STUDIO_E2E_OWNER'] ?? 'owner@studio.test'
const REFLEX = process.env['STUDIO_E2E_REFLEX'] ?? 'http://127.0.0.1:5490'

type Told = {
  readonly id: string
  readonly title: string
  readonly page: string
  readonly version: string
  readonly context: readonly (readonly [string, string])[]
  readonly errors: readonly { readonly said: string }[]
  readonly picture: { readonly data: string; readonly source: string } | null
}

const toldTo = async (page: Page): Promise<readonly Told[]> =>
  (await (await page.request.get(`${REFLEX}/reports`)).json()) as readonly Told[]

const probed = async (page: Page, info: TestInfo, name: string, but?: string) => {
  const width = page.viewportSize()?.width ?? 0
  await page.screenshot({ path: info.outputPath(`${name}.png`) })
  const findings = await probePage(page, info.project.use.hasTouch === true, width)
  const own = findings.filter(({ element }) => but === undefined || !element.includes(but))
  expect(own, name).toEqual([])
}

const form = (page: Page) => page.getByRole('dialog', { name: /Report a bug|Suggest an improve/ })
const picture = (page: Page) => page.getByAltText('What goes along: the page as it was seen')

test.beforeEach(async ({ page }) => {
  const isPlayed = await page.request.get(`${REFLEX}/reports`).then(
    (answer) => answer.ok(),
    () => false,
  )
  test.skip(!isPlayed, `no Reflex is played at ${REFLEX}`)
  const signedIn = await page.request.post('/api/v1/development/sign-in', {
    data: { email: OWNER_EMAIL },
  })
  expect(signedIn.ok()).toBe(true)
})

test('a page is reported, and its answer comes back', async ({ page }, info) => {
  const { id } = await harbourGame(page.request)
  await page.goto(`/audition/${id}`)
  await expect(page.getByRole('tab', { name: /Sounds/ })).toBeVisible()
  // On the smallest phone the page of a game scrolls under its own bar, this button with it.
  await probed(page, info, 'entry', 'cast-button')

  await page.getByRole('button', { name: 'Report a bug' }).click()
  await expect(picture(page)).toBeVisible({ timeout: 20_000 })
  await probed(page, info, 'form')

  const title = `The strip jumps ${info.project.name} ${Date.now()}`
  await page.getByRole('button', { name: 'Send report' }).click()
  await expect(page.getByRole('alert')).toHaveText('Say in a few words what it is about first.')
  await page.getByLabel('What went wrong?').fill(title)
  await page.getByLabel(/More about it/).fill('I chose a moment, and it went back to the first.')
  await page.getByText('What goes along by itself').click()
  await expect(form(page).getByText('Viewport')).toBeVisible()
  await probed(page, info, 'form-filled')
  await page.getByRole('button', { name: 'Send report' }).click()
  await expect(page.getByRole('heading', { name: 'Thank you, it is in.' })).toBeFocused()
  await probed(page, info, 'thanks')

  await expect.poll(async () => (await toldTo(page)).some((one) => one.title === title)).toBe(true)
  const all = await toldTo(page)
  const told = all.find((one) => one.title === title)
  expect(told?.page).toContain(`/audition/${id}`)
  expect(told?.version).toMatch(/^[\da-f]{7}$/)
  expect(told?.picture?.source).toBe('captured')
  expect(Object.fromEntries(told?.context ?? [])).toMatchObject({
    Game: id,
    Tab: 'Sounds',
    Moment: 'boat.docks',
    Role: 'owner',
  })
  expect(JSON.stringify(told?.context)).not.toContain('Harbour')

  await page.getByRole('button', { name: 'My reports' }).click()
  const row = page.getByRole('button', { name: new RegExp(title) })
  await expect(row).toContainText('Received')

  const number = all.length - all.findIndex((one) => one.title === title)
  await page.goto('/jobs')
  const words = 'It now stays at the moment you chose. Thank you for telling.'
  const answered = await page.request.post(`${REFLEX}/answer`, {
    data: { number, words, version: told?.version, points: 2, picture: told?.picture?.data },
  })
  expect(answered.ok()).toBe(true)
  await page.reload()
  await expect(page.getByText('1 new answer').first()).toBeAttached()
  await page.screenshot({ path: info.outputPath('mark.png') })

  await page.goto('/reports')
  await expect(page.getByText(words)).toBeVisible()
  await expect(row).toContainText('Fixed')
  await expect(row).toContainText('2 points')
  await expect(page.getByAltText('How it looks now')).toBeVisible()
  await probed(page, info, 'list')

  await page.getByRole('button', { name: '2 stars' }).click()
  await page.getByLabel('What is still missing?').fill('It still jumps after a reload.')
  await page.getByRole('button', { name: 'Send', exact: true }).click()
  await expect(row).toContainText('Open again')
  await page.getByRole('button', { name: 'Change' }).click()
  await page.getByRole('button', { name: '5 stars' }).click()
  await expect(row).toContainText('Fixed')
  await page.reload()
  await expect(page.getByText('new answer')).toHaveCount(0)
})

test('an open dialog is reported with its name, and stays open', async ({ page }, info) => {
  const { id } = await harbourGame(page.request)
  await page.goto(`/audition/${id}`)
  await page.getByRole('button', { name: /Only you|people|person/i }).click()
  const access = page.getByRole('dialog', { name: 'Who may open this game' })
  const report = access.getByRole('button', { name: 'Report a bug' })
  await report.click()
  await page.getByText('What goes along by itself').click()
  await expect(form(page).getByText('Who may open this game')).toBeVisible()
  await expect(picture(page)).toBeVisible({ timeout: 20_000 })
  await page.screenshot({ path: info.outputPath('form-over-dialog.png') })
  await page.keyboard.press('Escape')
  await expect(access).toBeVisible()
  await expect(report).toBeFocused()
})

test('a page that broke can be reported, with the error it met', async ({ page }, info) => {
  await page.goto('/')
  await page.route('**/api/v1/generation/jobs/**', (route) =>
    route.fulfill({ status: 500, json: { error: 'Something went wrong', code: 'internal' } }),
  )
  await page.goto('/jobs')
  await expect(page.getByRole('heading', { name: 'This page could not be shown.' })).toBeVisible()
  await probed(page, info, 'broken')
  await page.getByRole('button', { name: 'Report a bug' }).click()
  await page.getByText('What goes along by itself').click()
  await expect(
    form(page)
      .getByText(/answered 500: Something went wrong/)
      .first(),
  ).toBeVisible()
})

test('what cannot be sent waits on the device and goes out by itself', async ({ page }, info) => {
  await page.goto('/reports')
  await page.getByRole('button', { name: 'Suggest an improvement' }).click()
  const title = `Sort by date ${info.project.name} ${Date.now()}`
  await page.getByLabel('What could be better?').fill(title)
  await page.route('**/api/v1/reports', (route) => route.abort())
  await page.getByRole('button', { name: 'Send idea' }).click()
  await expect(page.getByRole('heading', { name: 'It waits on this device.' })).toBeVisible()
  expect((await toldTo(page)).some((one) => one.title === title)).toBe(false)

  await page.unroute('**/api/v1/reports')
  await page.reload()
  await expect.poll(async () => (await toldTo(page)).some((one) => one.title === title)).toBe(true)
})
