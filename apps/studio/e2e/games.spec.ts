import { expect, test, type APIRequestContext, type TestInfo } from '@playwright/test'
// The games (docs/specs/011-games/games.md), the whole way: a house tells of an item, a person chooses another take on the
// page, the game's keeper takes the word, and the page says by itself that it plays. Then what a member may see of it.
import { createHash } from 'node:crypto'
import { probePage } from './probes'

const OWNER_EMAIL = process.env['STUDIO_E2E_OWNER'] ?? 'owner@studio.test'
const API = '/api/v1/games'

/** A drawing would be a document; a picture of one colour is the smallest true PNG. */
const PICTURES = {
  lit: 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8DwHwAFBQIAX8jx0gAAAABJRU5ErkJggg==',
  out: 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==',
} as const

const bytesOf = (name: keyof typeof PICTURES) => Buffer.from(PICTURES[name], 'base64')
const fileOf = (name: keyof typeof PICTURES) =>
  `${createHash('sha256').update(bytesOf(name)).digest('hex')}.png`

const signIn = async (request: APIRequestContext, email: string) => {
  expect((await request.post('/api/v1/development/sign-in', { data: { email } })).ok()).toBe(true)
}

/** Somebody to give a game to; whoever is in the team already stays there. */
const invite = async (request: APIRequestContext, email: string) => {
  await request.post('/api/v1/invites', { data: { email, role: 'member' } })
}

/** A house of its own for each run, so that runs never meet. */
const toldHouse = async (request: APIRequestContext, info: TestInfo) => {
  const name = `Harbour ${info.project.name} ${Date.now()}`
  const { id, key } = (await (await request.post(`${API}/houses`, { data: { name } })).json()) as {
    id: string
    key: string
  }
  const byKey = async (method: 'PUT' | 'POST', path: string, data: unknown) => {
    const answer = await request.fetch(`${API}${path}`, {
      method,
      headers: { authorization: `Bearer ${key}` },
      data,
    })
    expect(answer.ok(), await answer.text()).toBe(true)
    return answer
  }
  const stops = ['Side by side', 'The changes', 'Fresh eyes', 'On the page'].map((stop, index) => ({
    id: `s${index}`,
    name: stop,
    ...(index === 0 && { wide: true }),
  }))
  const follows = { says: 'The page follows by itself.', seconds: 30 }
  const funnel = [
    { id: 'seen', name: 'Photos looked at', count: 18_072 },
    { id: 'made', name: 'Being made', count: 28, says: '22 set aside' },
    { id: 'passed', name: 'Passed all checks', count: 1, plays: true },
    { id: 'game', name: 'In the game', count: 0 },
  ]
  const line = {
    id: 'views',
    stops,
    funnel,
    choice: follows,
    wish: { says: 'A lane hears it.' },
    wishForAll: { says: 'The older ones are held against it too.' },
  }
  const game = { id: 'harbour', name, lines: [line], agents: 2 }
  await byKey('PUT', '/tell/games', { games: [game] })
  for (const picture of ['lit', 'out'] as const)
    await byKey('PUT', `/tell/harbour/files/${fileOf(picture)}`, bytesOf(picture))
  const tell = (stands: 'lit' | 'out') =>
    byKey('PUT', '/tell/harbour/items', {
      line: 'views',
      items: [
        {
          id: 'ferry',
          name: 'The ferry at the quay',
          by: 'Lane 1',
          at: new Date().toISOString(),
          results: [
            {
              stop: 's0',
              pictures: [{ file: fileOf('lit'), alt: 'A quay' }, { file: fileOf('out') }],
              play: {
                files: [fileOf('lit'), fileOf('out')],
                ratio: 1.3333,
                rings: [
                  [25, 25, 5],
                  [75, 75, 5],
                ],
                at: '2020-01-01T10:00:00.000Z',
              },
            },
            {
              stop: 's1',
              pictures: [{ file: fileOf(stands) }],
              places: [
                {
                  id: 'lamp',
                  name: 'The lamp',
                  stands,
                  takes: [
                    { id: 'lit', file: fileOf('lit'), name: 'The lamp is lit' },
                    { id: 'out', file: fileOf('out'), name: 'The lamp is out', by: 'Lane 1' },
                  ],
                },
              ],
            },
            { stop: 's2', words: 'Whole, and it belongs there' },
          ],
        },
      ],
    })
  await tell('lit')
  return { id, name, byKey, tell }
}

test('a word goes in at a stop, and the rest follows by itself', async ({ page }, info) => {
  await signIn(page.request, OWNER_EMAIL)
  await invite(page.request, 'ada@studio.test')
  await signIn(page.request, 'ada@studio.test')
  await signIn(page.request, OWNER_EMAIL)
  const house = await toldHouse(page.request, info)
  await page.goto('/games')
  const game = page.getByRole('region', { name: house.name })
  await expect(game.getByText('Two agents are at it')).toBeVisible()
  const { width } = page.viewportSize()!
  expect(await probePage(page, info.project.use.hasTouch === true, width)).toEqual([])

  await game.getByRole('button', { name: /The changes/ }).click()
  await game.getByRole('button', { name: 'The lamp is out' }).click()
  await expect(game.getByText('It takes about half a minute.')).toBeVisible()
  expect(await probePage(page, info.project.use.hasTouch === true, width)).toEqual([])
  await game.getByRole('button', { name: 'Use this one' }).click()
  await expect(game.getByText(/Waits for the game to take it/)).toBeVisible()

  const lease = { by: 'Lane 1', seconds: 60, games: ['harbour'] }
  const { word } = (await (await house.byKey('POST', '/words/take', lease)).json()) as {
    word: { id: string; lease: string; take: string }
  }
  expect(word.take).toBe('out')
  await house.tell('out')
  await house.byKey('POST', `/words/${word.id}/end`, {
    lease: word.lease,
    plays: true,
    says: 'On the page',
  })
  const became = game.getByRole('list', { name: 'What was said' })
  await expect(became.getByText('On the page')).toBeVisible({ timeout: 15_000 })
  const takes = game.getByRole('list', { name: 'The lamp' })
  await expect(takes.getByRole('button', { name: 'The lamp is out' })).toHaveAttribute(
    'aria-pressed',
    'true',
  )

  await game.getByRole('textbox', { name: 'Say what should differ' }).fill('Never a red lamp')
  await expect(game.getByText('A lane hears it.')).toBeVisible()
  await game.getByRole('button', { name: 'For all, old and new' }).click()
  await expect(game.getByText('The older ones are held against it too.')).toBeVisible()
  expect(await probePage(page, info.project.use.hasTouch === true, width)).toEqual([])
  await game.getByRole('button', { name: 'Say it' }).click()
  await expect(became.getByText(/For all, old and new. Heard/)).toBeVisible()

  await page.goto('/games/access')
  await expect(page.getByRole('heading', { name: house.name })).toBeVisible()
  expect(await probePage(page, info.project.use.hasTouch === true, width)).toEqual([])
})

test('two pictures are played, judged and learned from', async ({ page }, info) => {
  await signIn(page.request, OWNER_EMAIL)
  const house = await toldHouse(page.request, info)
  await page.goto('/games')
  const game = page.getByRole('region', { name: house.name })
  const counts = game.getByRole('list', { name: 'How many there are at each part' })
  await expect(counts.getByRole('listitem').filter({ hasText: 'Ready to play' })).toContainText('1')
  await counts.getByRole('button', { name: 'Play' }).click()
  const play = page.getByRole('dialog', { name: 'The ferry at the quay' })
  const changed = play.getByRole('button', { name: 'Changed photo' })
  const { width, height } = (await changed.boundingBox())!
  const { width: wide } = page.viewportSize()!
  expect(await probePage(page, info.project.use.hasTouch === true, wide)).toEqual([])

  await changed.click({ position: { x: width * 0.25, y: height * 0.25 } })
  await expect(play.getByText('Found. One to go.')).toBeVisible()
  await play.getByRole('button', { name: 'Original photo' }).focus()
  await page.keyboard.press('ArrowRight')
  for (const key of ['ArrowRight', 'ArrowRight', 'ArrowDown', 'ArrowDown'])
    await page.keyboard.press(`Shift+${key}`)
  await page.keyboard.press('Enter')
  await expect(play.getByText('All found.')).toBeVisible()
  await play.getByRole('textbox').fill('The lamp looks pasted on')
  await play.getByRole('button', { name: 'So-so' }).click()
  await expect(play.getByText('Heard. The agents learn from it.')).toBeVisible()
  expect(await probePage(page, info.project.use.hasTouch === true, wide)).toEqual([])
  await page.keyboard.press('Escape')
  await expect(play).toBeHidden()
  await expect(counts.getByText('1 so-so')).toBeVisible()
  await expect(counts.getByRole('button')).toHaveCount(0)

  await page.goto('/games/feedback')
  const pending = page.getByRole('region', { name: house.name })
  await expect(pending.getByText('So-so. The lamp looks pasted on')).toBeVisible()
  expect(await probePage(page, info.project.use.hasTouch === true, wide)).toEqual([])
  const lease = { by: 'Lane 1', seconds: 60, games: ['harbour'] }
  const { word } = (await (await house.byKey('POST', '/words/take', lease)).json()) as {
    word: { rating: string; played: { found: (number | null)[] } }
  }
  expect(word.rating).toBe('so-so')
  expect(word.played.found.every((after) => after !== null)).toBe(true)
  await pending.getByRole('button', { name: 'Take it back' }).click()
  await expect(pending).toBeHidden()
})

test('a game is found by a few of its letters', async ({ page }, info) => {
  await signIn(page.request, OWNER_EMAIL)
  const house = await toldHouse(page.request, info)
  const bare = { id: 'old-mill', name: `Mill of ${house.name}`, lines: [], agents: 0 }
  await house.byKey('PUT', '/tell/games', { games: [bare] })
  await page.goto('/games')
  const width = page.viewportSize()!.width
  const open = page.getByRole('button', { name: /^Find a game|^All games/ }).last()
  await page.waitForLoadState('networkidle')
  const before = await page.locator('.gm-game').first().boundingBox()
  await open.click()
  const field = page.getByRole('combobox', { name: 'Find a game' })
  await expect(field).toBeFocused()
  // It lies over the page: nothing under it moves.
  expect(await page.locator('.gm-game').first().boundingBox()).toEqual(before)
  expect(await probePage(page, info.project.use.hasTouch === true, width)).toEqual([])

  const number = house.name.split(' ').at(-1) ?? ''
  await field.fill(`mill ${number}`)
  const others = page.getByRole('group', { name: 'Nothing to make yet' })
  await expect(others.getByRole('option', { name: bare.name })).toBeVisible()
  await field.fill(`harb ${number}`)
  await page.screenshot({ path: info.outputPath('find-a-game.png') })
  await field.press('Enter')
  await expect(page).toHaveURL(/\/games\/[^/]+$/u)
  await expect(page.getByRole('region', { name: house.name })).toBeVisible()
  await expect(page.getByRole('combobox')).toHaveCount(0)
})
