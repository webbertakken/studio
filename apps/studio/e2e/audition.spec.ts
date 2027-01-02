// Audition (docs/specs/010-audition/audition.md). Sounds: ten that a casting found are heard, kept and turned down, a wish
// casts anew while the page tells how far that is, and what was left out is brought back; ten more of one sound, ten more of one of those, and so on; the
// latest ten stand first, each row behind the sound it came from, past any number of rows. Narration: a line is written
// anew where it stands, one is added, and both are there again after a reload and after a look at the other tab. A line is
// said again (without a key the local studio hums, so nothing is paid), and the recording before it can be taken back.
// Music: a song is really heard, from any second and from its loudest part, goes on where it was left, and is there again
// once its place is settled. Songs that a casting found stand in the judge's order and do not move as one is pressed, are
// kept, turned down and brought back, and a wish casts new ones while the old ones stay to be heard.
import {
  expect,
  test,
  type APIRequestContext,
  type Locator,
  type Page,
  type TestInfo,
} from '@playwright/test'
import { Wav } from '../src/shared/audition/ear/wav'
import { sheetOf } from '../src/shared/audition/harbourLights.fixture'
import { castingOf, harbourGame, tellCastings, wholeOf } from './harbourGame'
import { songCastingOf, songGame, wholeSongsOf } from './harbourSongs'
import { probePage } from './probes'

const OWNER_EMAIL = process.env['STUDIO_E2E_OWNER'] ?? 'owner@studio.test'
const API = '/api/v1/audition'
const RATE = 16_000

/** A struck tone of half a second, another for each pitch; a longer one is struck twice a second. */
const struck = (pitch: number, seconds = 0.5): Buffer =>
  Buffer.from(
    Wav.write({
      rate: RATE,
      samples: Float32Array.from(
        { length: RATE * seconds },
        (_, index) =>
          Math.exp(-(index % (RATE / 2)) / (600 + pitch * 60)) *
          Math.sin((index / RATE) * 2 * Math.PI * (180 + pitch * 25)) *
          0.6,
      ),
    }),
  )

/** Where something stands in what scrolls, in whole pixels. */
const topOf = async (shown: Locator): Promise<number> =>
  shown.evaluate((element) => {
    let scrolled = 0
    for (let up = element.parentElement; up !== null; up = up.parentElement)
      scrolled += up.scrollTop
    return Math.round(element.getBoundingClientRect().top + scrolled)
  })

/** The invented game, without its pictures; answers its id. */
const pushedGame = async (request: APIRequestContext, change: object = {}): Promise<string> => {
  const added = await request.post(`${API}/games`, { data: { name: 'Harbour Lights' } })
  const { game, key } = (await added.json()) as { game: { id: string }; key: string }
  const { moments, ...sheet } = sheetOf(change)
  const unpictured = moments.map((moment) => {
    const { picture: _, ...rest } = { picture: undefined, ...moment }
    return rest
  })
  const pushed = await request.post(`${API}/push`, {
    headers: { authorization: `Bearer ${key}` },
    data: { sheet: { ...sheet, moments: unpictured }, files: {} },
  })
  expect(pushed.ok(), await pushed.text()).toBe(true)
  return game.id
}

/** A game with thirty sounds at its first moment; answers its id. */
const gameWithSounds = async (request: APIRequestContext): Promise<string> => {
  const game = await pushedGame(request)
  await Promise.all(
    Array.from({ length: 30 }, async (_, place) => {
      const filed = await request.post(`${API}/games/${game}/takes`, {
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
  return game
}

/** Files a song of half a minute for the harbour, loudest from its fifteenth second on. */
const composed = async (request: APIRequestContext, game: string, title: string, pitch: number) => {
  const filed = await request.post(`${API}/games/${game}/songs`, {
    multipart: {
      song: JSON.stringify({
        moment: 'harbour',
        title,
        about: '120 beats a minute',
        prompt: 'Low water and a slow bell.',
        model: 'ace-music-v1-flash',
        seed: pitch,
        seconds: 30,
        level: -24,
        shape: Array.from({ length: 80 }, (_, bar) => (bar >= 40 && bar < 67 ? 100 : 40)),
      }),
      file: { name: 'song.wav', mimeType: 'audio/wav', buffer: struck(pitch, 30) },
    },
  })
  expect(filed.ok(), await filed.text()).toBe(true)
}

const signIn = async (page: Page) => {
  const signedIn = await page.request.post('/api/v1/development/sign-in', {
    data: { email: OWNER_EMAIL },
  })
  expect(signedIn.ok()).toBe(true)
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
  await signIn(page)
  const game = await gameWithSounds(page.request)
  await page.goto(`/audition/${game}`)

  const rows = page.locator('.more-row')
  const more = page.getByRole('button', { name: /^Ten more/ })
  await page.getByRole('button', { name: /^Rope on wood 1,/ }).click()
  await page.getByRole('button', { name: 'More like it' }).click()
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
  await expect(rows.first()).toContainText('Nearly the same')
  await expect(rows.first()).toContainText('Waits for a free machine.', { timeout: 15_000 })
  await check(page, 'waiting', testInfo)

  await rows.last().scrollIntoViewIfNeeded()
  await rows.last().locator('.more-source .aud-pad').click()
  if (testInfo.project.name === 'desktop') await expect(more).toBeInViewport({ ratio: 1 })
  await check(page, 'older', testInfo)

  await page.reload()
  await expect(rows).toHaveCount(7)
  await expect(rows.first()).toContainText('Nearly the same')
  await rows
    .first()
    .getByRole('button', { name: /^Clear the row/ })
    .click()
  await expect(rows).toHaveCount(6)
})

test('ten that were cast are heard, kept, turned down and cast anew', async ({
  page,
}, testInfo) => {
  test.setTimeout(90_000)
  await signIn(page)
  const game = await harbourGame(page.request, { thirty: ['boat.docks'] })
  const line = castingOf(game, 10)
  const told = await tellCastings(page, game, { lines: [line], whole: wholeOf(game, line) })
  await page.goto(`/audition/${game.id}`)
  const pads = page.getByRole('group', { name: 'The ten' }).locator('.aud-pad')
  const kept = page
    .getByRole('region', { name: 'In the game' })
    .getByRole('button', { name: /^Take/ })
  await expect(pads).toHaveCount(10)
  await expect(pads.first()).toHaveAccessibleName(/not heard yet$/)
  await check(page, 'ten', testInfo)

  const atRest = await topOf(pads.first())
  await pads.first().click()
  await expect(pads.first()).toHaveAccessibleName(/fit/i)
  expect(await topOf(pads.first()), 'no pad moves as one is pressed').toBe(atRest)
  await page.getByRole('button', { name: 'Keep', exact: false }).click()
  await expect(kept).toHaveCount(1)
  await page.getByRole('button', { name: /^Ugly/ }).click()
  await expect(kept).toHaveCount(0)
  await expect(pads.first()).toHaveAccessibleName(/turned down: ugly/)
  await check(page, 'refused', testInfo)
  await page.getByRole('button', { name: /^Undo/ }).click()
  await expect(kept).toHaveCount(1)

  await page.getByRole('button', { name: /72 made/ }).click()
  await page
    .getByRole('button', { name: /^Bring / })
    .first()
    .click()
  await expect(page.getByRole('region', { name: 'Brought back' })).toBeVisible()
  await check(page, 'left', testInfo)
  await page.getByRole('button', { name: /^Close/ }).click()

  told.progress = (id) =>
    castingOf(game, 6, {
      id,
      state: 'making',
      says: 'Second pass: 9 of 24 made',
      secondsLeft: 150,
      endedAt: null,
      wishes: ['drier'],
    })
  const wish = page.getByRole('textbox', { name: 'Say what you want to hear instead' })
  await wish.fill('drier')
  await check(page, 'wish', testInfo)
  await page.getByRole('button', { name: /^Ten new ones/ }).click()
  await expect(page.getByText('Second pass: 9 of 24 made')).toBeVisible()
  await expect(pads).toHaveCount(6)
  await expect(page.getByRole('region', { name: 'Cast before' })).toBeAttached()
  await expect(page.getByRole('button', { name: 'Take back: drier' })).toBeVisible()
  await check(page, 'running', testInfo)
  expect(told.asked.slice(-2)).toEqual(['POST wishes', 'POST castings'])
})

test('without a judge the page says so before a press, and with one ten more are heard', async ({
  page,
}, testInfo) => {
  await signIn(page)
  const game = await harbourGame(page.request, { thirty: ['boat.docks'] })
  const told = await tellCastings(page, game, { hasJudge: false })
  await page.goto(`/audition/${game.id}`)
  await expect(page.getByText(/The studio has no judge for sounds yet/)).toBeVisible()
  await expect(page.getByText(/casting all 2 is not offered/)).toBeVisible()
  await expect(page.getByRole('button', { name: /^Undo/ })).toBeHidden()
  await check(page, 'no-judge', testInfo)
  const first = page
    .getByRole('group', { name: 'The thirty from before' })
    .locator('.aud-pad')
    .first()
  const atRest = await topOf(first)
  await first.click()
  await expect(page.getByRole('region', { name: 'The sound in hand' })).toBeAttached()
  expect(await topOf(first), 'no pad moves as one is pressed').toBe(atRest)

  told.hasJudge = true
  await page.reload()
  await first.click()
  await page.getByRole('button', { name: 'More like it' }).click()
  await page.getByRole('button', { name: /^Ten more/ }).click()
  const more = page.locator('.more-row .thirty-one .aud-pad')
  await expect.poll(() => told.asked.filter((one) => one.endsWith('/hearings')).length).toBe(1)
  await more.nth(1).click()
  await expect(more.nth(1)).toHaveAccessibleName(/misses something the moment asks for$/)
  await check(page, 'more-heard', testInfo)
})

test('a line is said again, and the one before it can be taken back', async ({
  page,
}, testInfo) => {
  await signIn(page)
  const keeper = {
    id: 'keeper',
    name: 'The keeper',
    maker: 'elevenlabs',
    voice: 'keeper-1',
    model: 'eleven_v4',
    speaks: ['en'],
  }
  const game = await pushedGame(page.request, { voices: [keeper] })
  await page.goto(`/audition/${game}?tab=narration&moment=boat.docks`)
  const said = page.getByRole('list', { name: 'How it was said' }).getByRole('listitem')
  const field = page.getByRole('textbox', { name: 'Line 1, in English' })
  await field.click()

  await page.getByRole('button', { name: 'Say it 26 characters' }).click()
  await expect(said).toHaveCount(1)
  await field.fill('Home at last.')
  await field.press('Enter')
  await page.getByRole('button', { name: 'Say it again 13 characters' }).click()
  await expect(said).toHaveCount(2)
  await expect(said.first()).toContainText('Home at last.')
  await expect(said.first().getByLabel('The line is said like this')).toBeVisible()
  await check(page, 'said', testInfo)

  await page.getByRole('button', { name: 'Take this: earlier, Home, and dry. Mostly dry.' }).click()
  await expect(field).toHaveValue('Home, and dry. Mostly dry.')
  await page.reload()
  await expect(field).toHaveValue('Home, and dry. Mostly dry.')
  await field.click()
  await expect(said).toHaveCount(2)
})

test('a line is written anew and another is added, and both stay', async ({ page }, testInfo) => {
  await signIn(page)
  const game = await pushedGame(page.request, { languages: ['en', 'nl'] })
  await page.goto(`/audition/${game}?moment=boat.docks`)
  const field = (line: number, language: string) =>
    page.getByRole('textbox', { name: `Line ${line}, in ${language}` })
  await page.getByRole('tab', { name: /^Narration/ }).click()
  await expect(field(1, 'English')).toHaveValue('Home, and dry. Mostly dry.')

  await field(1, 'English').fill('Home at last, and the soup is still warm.')
  await expect(page.getByText('still the old line')).toBeHidden()
  await field(1, 'Dutch').fill('Eindelijk thuis, en de soep is nog warm.')
  await field(1, 'Dutch').press('Enter')
  await check(page, 'written', testInfo)
  await page.getByRole('button', { name: 'Another line for this moment' }).click()
  await page.keyboard.type('Mind the step!')
  await page.keyboard.press('Enter')
  await expect(page.getByText('new, no voice yet')).toBeVisible()
  await check(page, 'added', testInfo)

  await page.getByRole('tab', { name: /^Sounds/ }).click()
  await expect(page.getByRole('tab', { selected: true })).toHaveText(/^Sounds/)
  await page.getByRole('tab', { name: /^Narration/ }).click()
  await expect(field(1, 'English')).toHaveValue('Home at last, and the soup is still warm.')
  await expect(field(3, 'English')).toHaveValue('Mind the step!')
  await page.getByRole('button', { name: /^Next moment/ }).click()
  await expect(page.getByRole('tab', { name: /^Narration/ })).toHaveText('Narration 1 / 1')
  await page.reload()
  await expect(page.getByRole('tab', { name: /^Narration/ })).toHaveText('Narration 1 / 1')
  await expect(field(3, 'English')).toHaveValue('Mind the step!')
})

test('a song is heard, put in and settled, and stays', async ({ page }, testInfo) => {
  await signIn(page)
  const game = await pushedGame(page.request)
  await composed(page.request, game, 'Low Tide', 2)
  await composed(page.request, game, 'The Last Ferry', 9)
  await page.goto(`/audition/${game}?tab=music&moment=harbour`)
  const second = page.getByRole('slider', { name: 'Low Tide, from any second' })
  const seconds = async () => Number(await second.inputValue())

  await page.getByRole('button', { name: 'Play Low Tide' }).click()
  await expect(page.getByRole('button', { name: 'Hold Low Tide' })).toBeVisible()
  await expect.poll(seconds).toBeGreaterThan(0)
  await second.fill('5')
  await expect.poll(seconds).toBeGreaterThan(5)
  await expect(page.getByRole('link', { name: 'ACE Music' }).first()).toBeVisible()
  await check(page, 'heard', testInfo)

  const other = page.getByRole('slider', { name: 'The Last Ferry, from any second' })
  await page.getByRole('button', { name: 'Loudest' }).click()
  await expect.poll(seconds).toBeGreaterThan(14)
  await page.getByRole('button', { name: 'Play The Last Ferry' }).click()
  await expect.poll(async () => Number(await other.inputValue())).toBeGreaterThan(14)
  await page.getByRole('button', { name: 'Hold The Last Ferry' }).click()
  await page.reload()
  await expect.poll(seconds).toBeGreaterThan(14)

  await page.getByRole('button', { name: 'Keep The Last Ferry' }).click()
  await page.getByRole('button', { name: 'Keep Low Tide' }).click()
  await expect(page.getByRole('button', { name: 'Kept 2nd: Low Tide' })).toHaveText(/2nd/)
  await page.getByRole('button', { name: /^Next/ }).click()
  await expect(page.getByRole('tab', { name: /^Music/ })).toHaveText('Music 1 / 2')
  await check(page, 'settled', testInfo)
  await page.reload()
  await expect(page.getByRole('tab', { name: /^Music/ })).toHaveText('Music 1 / 2')
})

test('songs that were cast are heard, kept, turned down and cast anew, and no row moves', async ({
  page,
}, testInfo) => {
  test.setTimeout(120_000)
  await signIn(page)
  const game = await songGame(page.request)
  const line = songCastingOf(game, 8)
  const told = await tellCastings(page, game, { lines: [line], whole: wholeSongsOf(game, line) })
  await page.goto(`/audition/${game.id}?tab=music&moment=harbour`)
  const songs = page.locator('.song')
  const titles = songs.getByRole('heading')
  await expect(songs).toHaveCount(5)
  await expect(page.getByText('Low Tide stands first: it fits the place best.')).toBeVisible()
  await check(page, 'songs', testInfo)

  const tops = () => Promise.all([0, 1, 2, 3, 4].map((nth) => topOf(songs.nth(nth))))
  const atRest = await tops()
  // Each has other words of another length, and the second a name that no row has room for.
  for (const nth of [0, 1, 2, 3, 4]) {
    await songs.nth(nth).getByRole('button', { name: /^Play/ }).click()
    await expect(page.getByRole('region', { name: 'The song in hand' })).toContainText(
      (await titles.nth(nth).textContent()) ?? '',
    )
    expect(await tops(), 'no row moves as a song is pressed').toEqual(atRest)
  }
  await songs.nth(1).getByRole('button', { name: /^Play/ }).click()
  await page.getByRole('button', { name: 'Loudest' }).click()
  const second = songs.nth(1).getByRole('slider')
  await expect.poll(async () => Number(await second.inputValue())).toBeGreaterThan(10)
  await check(page, 'song-in-hand', testInfo)

  const inGame = page
    .getByRole('region', { name: 'In the game' })
    .getByRole('button', { name: /^Take/ })
  await page.getByRole('button', { name: 'Keep', exact: true }).click()
  await expect(inGame).toHaveCount(1)
  await page.getByRole('button', { name: /^Tiring/ }).click()
  await expect(inGame).toHaveCount(0)
  await expect(songs.nth(1)).toContainText('Turned down: tiring')
  expect(await tops(), 'no row moves as a song is turned down').toEqual(atRest)
  await page.getByRole('button', { name: /^Undo/ }).click()
  await expect(inGame).toHaveCount(1)

  const not = songs.nth(2).getByRole('button', { name: /^Not / })
  await not.click()
  await songs.nth(3).getByRole('button', { name: /^Not / }).click()
  await expect(songs.nth(2)).toContainText('Turned down')
  await expect(page.getByText('2 songs turned down')).toBeVisible()
  await expect(page.getByRole('button', { name: /^Make new songs/ })).toBeVisible()
  expect(await tops(), 'no row moves as songs are not picked').toEqual(atRest)
  await check(page, 'songs-not', testInfo)
  await not.click()
  await expect(page.getByText('1 song turned down')).toBeVisible()

  await page.getByRole('button', { name: /^3 more/ }).click()
  await expect(songs).toHaveCount(8)
  await page.getByRole('button', { name: /20 made/ }).click()
  await page
    .getByRole('button', { name: /^Bring / })
    .first()
    .click()
  await expect(page.getByRole('region', { name: 'Brought back' })).toBeVisible()
  await check(page, 'songs-left', testInfo)
  await page.getByRole('button', { name: /^Close/ }).click()

  told.progress = (id) =>
    songCastingOf(game, 0, {
      id,
      state: 'making',
      says: 'First pass: 3 of 12 made',
      secondsLeft: 1100,
      made: 3,
      good: null,
      endedAt: null,
      wishes: ['slower'],
    })
  const wish = page.getByRole('textbox', { name: 'Say what you want to hear instead' })
  await wish.fill('slower')
  await check(page, 'songs-wish', testInfo)
  await page.getByRole('button', { name: /^New songs/ }).click()
  await expect(page.getByText(/^First pass: 3 of 12 made/)).toBeVisible()
  await expect(page.getByRole('region', { name: 'Cast before' }).locator('.song')).toHaveCount(8)
  await expect(page.getByRole('button', { name: 'Take back: slower' })).toBeVisible()
  await check(page, 'songs-running', testInfo)
  expect(told.asked.slice(-2)).toEqual(['POST wishes', 'POST castings'])
})

test('without a judge for songs the page says so before a press', async ({ page }, testInfo) => {
  await signIn(page)
  const game = await songGame(page.request)
  await tellCastings(page, game, { hasJudge: false })
  await page.goto(`/audition/${game.id}?tab=music&moment=harbour`)
  await expect(page.getByText(/The studio has no judge for songs yet/)).toBeVisible()
  await expect(page.getByText(/casting all 2 is not offered/)).toBeVisible()
  await expect(page.locator('.song')).toHaveCount(12)
  const first = page.locator('.song').first()
  const atRest = await topOf(first)
  await first.getByRole('button', { name: /^Play/ }).click()
  await expect(page.getByRole('region', { name: 'The song in hand' })).toBeAttached()
  expect(await topOf(first), 'no row moves as a song is pressed').toBe(atRest)
  await check(page, 'songs-no-judge', testInfo)
})
