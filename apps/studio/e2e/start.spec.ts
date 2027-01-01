// The first page end to end (information-architecture.md, Make: nothing open): it opens on an empty composer, the works
// of before are one press away, and a new picture leaves the open one with the words kept.
import { expect, type Page, test, type TestInfo } from '@playwright/test'
import { probePage } from './probes'

const OWNER_EMAIL = process.env['STUDIO_E2E_OWNER'] ?? 'owner@studio.test'

const check = async (page: Page, name: string, testInfo: TestInfo) => {
  await page.waitForLoadState('networkidle')
  const touch = testInfo.project.use.hasTouch ?? false
  const findings = await probePage(page, touch, page.viewportSize()?.width ?? 0)
  await page.screenshot({ path: testInfo.outputPath(`${name}.png`) })
  expect(findings, `${name} probes`).toEqual([])
}

const question = (page: Page) => page.getByRole('heading', { name: 'What shall we make?' })
const prompt = (page: Page) => page.getByLabel('Prompt', { exact: true })

/** Puts a picture of the maker's own in the thread, so that there is a work to go back to. */
const bringPicture = async (page: Page) => {
  const bytes = await page.evaluate(async () => {
    const canvas = document.createElement('canvas')
    canvas.width = 640
    canvas.height = 480
    const context = canvas.getContext('2d')
    if (!context) throw new Error('no 2d context')
    context.fillStyle = '#b06a3b'
    context.fillRect(0, 0, 640, 480)
    const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, 'image/png'))
    if (!blob) throw new Error('no png')
    return [...new Uint8Array(await blob.arrayBuffer())]
  })
  await page
    .getByLabel('Start from a picture')
    .setInputFiles({ name: 'own.png', mimeType: 'image/png', buffer: Buffer.from(bytes) })
  await expect(page.getByRole('img', { name: 'Uploaded picture' })).toBeVisible()
}

test('starts empty, opens a work of before, and leaves it again with the words kept', async ({
  page,
}, testInfo) => {
  await page.request.post('/api/v1/development/sign-in', { data: { email: OWNER_EMAIL } })
  await page.goto('/')
  await expect(question(page)).toBeVisible()
  await bringPicture(page)
  await expect(question(page)).toHaveCount(0)

  // The menu leads back to the empty page; the work just made stands first.
  await page
    .getByRole('navigation', { name: 'Main' })
    .getByRole('link', { name: 'Make', exact: true })
    .click()
  await expect(page).toHaveURL(/\/$/u)
  await expect(question(page)).toBeVisible()
  const works = page.getByRole('region', { name: 'Pick up again' })
  await expect(works.getByRole('link', { name: /^Uploaded picture/u }).first()).toBeVisible()
  await check(page, 'start', testInfo)

  await works
    .getByRole('link', { name: /^Uploaded picture/u })
    .first()
    .click()
  await expect(page).toHaveURL(/\/\?v=/u)
  await expect(page.getByRole('button', { name: /^Make version 2/u })).toBeVisible()
  await check(page, 'start-opened', testInfo)

  await prompt(page).fill('A lighthouse at dusk')
  await page.getByRole('button', { name: 'New picture' }).click()
  await expect(question(page)).toBeVisible()
  await expect(prompt(page)).toHaveValue('A lighthouse at dusk')
  await expect(prompt(page)).toBeFocused()
  await expect(page.getByRole('button', { name: /^Make a picture/u })).toBeEnabled()

  // Back is the work again.
  await page.goBack()
  await expect(page.getByRole('button', { name: /^Make version 2/u })).toBeVisible()
})

test('Edit asks which picture first, and a link from before still opens it', async ({
  page,
}, testInfo) => {
  await page.request.post('/api/v1/development/sign-in', { data: { email: OWNER_EMAIL } })
  await page.goto('/')
  await bringPicture(page)
  await page.goto('/make?mode=edit')
  await expect(page).toHaveURL(/\/\?mode=edit$/u)
  const choice = page.getByRole('region', { name: 'Your pictures' })
  await expect(choice).toBeVisible()
  await check(page, 'start-edit', testInfo)
  await choice
    .getByRole('button', { name: /^Uploaded picture/u })
    .first()
    .click()
  await expect(page.getByRole('button', { name: /Draw the shape to edit/u })).toBeVisible()
  await page.getByRole('button', { name: 'Other picture' }).click()
  await expect(choice).toBeVisible()
})
