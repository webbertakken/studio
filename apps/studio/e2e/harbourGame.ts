// Harbour Lights with castings, for the end-to-end test of Audition's Sounds: the game, its pictures and every sound are
// really there; what castings answer is told here, as no machine and no judge stand beside a test.
import type { APIRequestContext, Page, Route } from '@playwright/test'
import { expect } from '@playwright/test'
import type { SoundIdea } from '../src/shared/audition/auditionApi'
import { Wav } from '../src/shared/audition/ear/wav'
import { sheetOf } from '../src/shared/audition/harbourLights.fixture'
import type { CastingLine, WholeCasting } from '../src/shared/casting/castingApi'
import type { AskedMoreHeard } from '../src/shared/casting/moreHeard'
import type { Refusal, Wish } from '../src/shared/casting/steering'

const API = '/api/v1/audition'
const RATE = 16_000

/** A struck tone: the higher its number, the brighter and the shorter it is. */
const struck = (tone: number): Buffer =>
  Buffer.from(
    Wav.write({
      rate: RATE,
      samples: Float32Array.from({ length: RATE * 0.5 }, (_, index) => {
        const at = index / RATE
        const beat = 1 + 0.6 * Math.sin(at * (30 + tone * 9))
        return (
          0.5 * beat * Math.exp(-at * (6 + tone)) * Math.sin(at * 2 * Math.PI * (180 + tone * 37))
        )
      }),
    }),
  )

const NAMES = [
  'Rope on wood',
  'Hull nudge',
  'Tyre squeak',
  'Plank knock',
  'Chain slack',
  'Water slap',
  'Bollard thud',
  'Wet hawser',
  'Fender sigh',
  'Gangway clack',
  'Winch tick',
  'Oar on gunwale',
] as const

const HEARD = [
  'A wet rope lands on planks and lies still.',
  'Something heavy leans on wood, once.',
  'Rubber gives way with a short squeak.',
  'A knock on a hollow plank, close by.',
  'A few links of chain settle.',
  'Water slaps a hull and runs off.',
  'A dull thud on iron, no ring.',
  'A thick rope tightens and creaks.',
  'Air leaves a soft fender.',
  'A light board falls into its place.',
] as const

type Filed = { readonly file: string; readonly name: string }

export type HarbourGame = {
  readonly id: string
  /** What castings may put on the page: twelve sounds that no thirty holds. */
  readonly found: readonly Filed[]
}

type Moments = readonly { readonly id: string; readonly name: string }[]

/** The game with `moments` beside its own two, and thirty sounds from before at those named in `thirty`. */
export const harbourGame = async (
  request: APIRequestContext,
  {
    moments = [],
    thirty = [],
    pictures = {},
  }: {
    readonly moments?: Moments
    readonly thirty?: readonly string[]
    /** What a moment's picture is made of, as the sheet says it, with its files by their hashes. */
    readonly pictures?: { readonly [moment: string]: object }
  } = {},
  files: Readonly<Record<string, string>> = {},
  upload: (key: string) => Promise<void> = async () => {},
): Promise<HarbourGame> => {
  const added = await request.post(`${API}/games`, { data: { name: 'Harbour Lights' } })
  const { game, key } = (await added.json()) as { game: { id: string }; key: string }
  await upload(key)
  const base = sheetOf()
  const more = moments.map((one) => ({
    ...one,
    group: 'night',
    when: 'A ferry comes in and its bell is still',
    sound: { seconds: 0.5, pool: 3 },
  }))
  const sheet = {
    ...base,
    moments: [...base.moments, ...more].map((moment) => {
      const { picture: _, ...rest } = { picture: undefined, ...moment }
      const picture = pictures[moment.id]
      return picture === undefined ? rest : { ...rest, picture }
    }),
  }
  const pushed = await request.post(`${API}/push`, {
    headers: { authorization: `Bearer ${key}` },
    data: { sheet, files },
  })
  expect(pushed.ok(), await pushed.text()).toBe(true)

  const file = async (
    moment: string,
    place: number,
    name: string,
    tone: number,
  ): Promise<Filed> => {
    const filed = await request.post(`${API}/games/${game.id}/takes`, {
      multipart: {
        take: JSON.stringify({
          moment,
          place,
          name,
          prompt: `${name}, close by, in a small harbour at night. TrackType: SFX`,
          model: 'stable-audio-3-small-sfx',
          seed: place,
        }),
        file: { name: 'take.wav', mimeType: 'audio/wav', buffer: struck(tone) },
      },
    })
    expect(filed.ok(), await filed.text()).toBe(true)
    return { file: ((await filed.json()) as { file: string }).file, name }
  }
  await Promise.all(
    thirty.flatMap((moment) =>
      Array.from({ length: 30 }, (_, place) =>
        file(moment, place, `${NAMES[place % 12] ?? 'Rope'} ${place + 1}`, 20 + place),
      ),
    ),
  )
  const found = await Promise.all(
    NAMES.map((name, index) => file('boat.docks', 30 + index, name, index)),
  )
  return { id: game.id, found }
}

/** A casting of the harbour that found so many of its sounds. */
export const castingOf = (
  { found }: HarbourGame,
  count: number,
  change: Partial<CastingLine> = {},
): CastingLine => ({
  id: 'casting-1',
  moment: 'boat.docks',
  subject: 'sound',
  inFront: 10,
  state: 'done',
  says: `${count} sounds of ${count + 14} that were good enough`,
  waits: null,
  why: null,
  wishes: [],
  secondsLeft: null,
  made: 72,
  good: count + 14,
  shortlist: found.slice(0, count).map(({ file, name }, index) => ({
    take: `${index < 6 ? 1 : 2}${'abcdefgh'.charAt(index % 8)}-${(index % 6) + 1}`,
    file,
    name,
    prompt: `${name}, close by, in a small harbour at night. TrackType: SFX`,
    idea: `1${'abcdefgh'.charAt(index % 8)}`,
    rank: index + 1,
    fit: 0.95 - index * 0.03,
    best: [
      { ask: 'Is it one single sound?', wants: 'yes' },
      { ask: 'Does it end by itself?', wants: 'yes' },
    ],
    worst: { ask: 'Is it recorded close by?', wants: 'yes' },
    heard: HEARD[index] ?? 'A knock.',
    change: index % 3 === 0 ? 'Less water at the end' : 'Heavier wood',
  })),
  suggests: ['Less water at the end', 'Heavier wood'],
  startedAt: '2026-12-30T01:00:00.000Z',
  endedAt: '2026-12-30T01:09:00.000Z',
  ...change,
})

/** All of a casting: two passes, and what was left out with its reasons. */
export const wholeOf = (game: HarbourGame, line: CastingLine): WholeCasting => {
  const left = game.found.slice(line.shortlist.length)
  const ideas = ['Rope on planks', 'Hull on tyres', 'Chain and iron'].map((name, index) => ({
    id: `1${'abc'.charAt(index)}`,
    name,
    prompt: `${name}, close by. TrackType: SFX`,
    from: null,
  }))
  const take = (id: string, file: string | null, reason: string) => ({
    id,
    idea: id.split('-')[0] ?? '1a',
    file,
    seconds: file === null ? null : 0.4,
    isListed: false,
    left: reason,
    answers: null,
    heard: null,
    change: null,
    song: null,
  })
  return {
    ...line,
    brief: '',
    questions: [],
    judge: 'fake-judge',
    passes: [
      { ideas, ready: 43, gated: 4, lost: 1 },
      {
        ideas: [{ id: '2a', name: 'Wet rope on planks', prompt: 'A wet rope.', from: '1a' }],
        ready: 22,
        gated: 2,
        lost: 0,
      },
    ],
    takes: [
      ...left.map(({ file }, index) =>
        take(
          `${['1a', '1b', '2a'][index % 3]}-${index + 2}`,
          file,
          index % 2 === 0 ? 'too like Rope on wood' : 'weak: Is it recorded close by?',
        ),
      ),
      take('1a-6', null, 'silent'),
      take('1c-6', null, 'clipped'),
    ],
  }
}

export type Told = {
  lines: CastingLine[]
  /** The castings of a moment before its newest. */
  earlier: CastingLine[]
  wishes: Wish[]
  refusals: Refusal[]
  whole: WholeCasting | null
  hasJudge: boolean
  /** How the newest casting of each moment goes on when it is looked at. */
  progress?: (id: string) => CastingLine
  /** Every call that changed something, as method and path. */
  readonly asked: string[]
}

/** Answers the calls for castings from what is told, which a test may change as it goes. */
export const tellCastings = async (
  page: Page,
  { id }: Pick<HarbourGame, 'id'>,
  told: Partial<Omit<Told, 'asked'>> = {},
): Promise<Told> => {
  const at: Told = {
    lines: [],
    earlier: [],
    wishes: [],
    refusals: [],
    whole: null,
    hasJudge: true,
    asked: [],
    ...told,
  }
  let count = 1
  const items = (route: Route, all: readonly unknown[]) =>
    route.fulfill({
      json: { items: all, judges: { sound: at.hasJudge, music: at.hasJudge }, nextCursor: null },
    })
  const gone = (route: Route) => route.fulfill({ status: 204, body: '' })
  const wishesOf = (route: Route, asked: string | undefined) => {
    const method = route.request().method()
    if (method === 'GET') return items(route, at.wishes)
    if (method === 'DELETE') {
      at.wishes = at.wishes.filter((one) => one.id !== asked)
      return gone(route)
    }
    const { words, moment, subject } = route.request().postDataJSON() as Omit<Wish, 'id' | 'madeAt'>
    const wish = {
      id: `wish-${(count += 1)}`,
      words,
      moment,
      subject,
      madeAt: '2026-12-30T01:10:00.000Z',
    }
    at.wishes = [...at.wishes, wish]
    return route.fulfill({ status: 201, json: wish })
  }
  const castingsOf = (route: Route, asked: URLSearchParams) => {
    const moment = asked.get('moment')
    const lines = [...at.lines, ...(moment === null ? [] : at.earlier)].filter(
      ({ subject }) => subject === asked.get('subject'),
    )
    if (route.request().method() === 'GET')
      return items(
        route,
        lines.filter((one) => moment === null || one.moment === moment),
      )
    const { moments } = route.request().postDataJSON() as { moments: string[] }
    const begun = moments.map((one) => ({ id: `casting-${(count += 1)}`, moment: one }))
    return route.fulfill({ status: 201, json: { begun, running: [] } })
  }
  const oneCasting = (route: Route, [id, act, take, last]: readonly string[]) => {
    const line = at.progress?.(id ?? '') ?? at.lines.find((one) => one.id === id)
    if (last === 'rescue')
      return route.fulfill({
        json: { file: at.whole?.takes.find((one) => one.id === take)?.file },
      })
    if (line === undefined)
      return route.fulfill({ status: 404, json: { error: 'No such casting', code: 'not_found' } })
    if (act === 'progress') return route.fulfill({ json: line })
    if (act === 'stop') {
      const stopped = { ...line, state: 'stopped' as const, secondsLeft: null, waits: null }
      at.lines = at.lines.map((one) => (one.id === id ? stopped : one))
      return route.fulfill({ json: stopped })
    }
    const nothing = { brief: '', questions: [], judge: null, passes: [], takes: [] }
    return route.fulfill({ json: at.whole ?? { ...line, ...nothing } })
  }
  let row: AskedMoreHeard['sounds'] = []
  const hearingOf = (route: Route) => {
    if (route.request().method() === 'POST') {
      row = (route.request().postDataJSON() as AskedMoreHeard).sounds
      return route.fulfill({ status: 201, json: { id: at.hasJudge ? 'hearing' : null } })
    }
    const sounds = row.map(({ id: sound }, index) => ({
      id: sound,
      fits: index % 3 !== 1,
      misses: index % 3 === 1 ? { ask: 'Is it recorded close by?', wants: 'yes' } : null,
      heard: HEARD[index] ?? 'A knock.',
      change: null,
    }))
    return route.fulfill({ json: { state: 'done', why: null, sounds } })
  }
  const changedWords = (route: Route) => {
    const { from, wish } = route.request().postDataJSON() as { from: SoundIdea; wish: string }
    return route.fulfill({
      json: { name: from.name, prompt: `${from.prompt.replace('close by', wish)} Bone dry.` },
    })
  }
  // The page of the game holds no take that a casting left out.
  await page.route(`**${API}/games/${id}`, async (route) => {
    const answer = await route.fetch()
    type Held = Record<string, { file: string }[]>
    const game = (await answer.json()) as { takes: Held; songs: Held }
    const left = new Set(at.whole?.takes.map(({ file }) => file))
    const without = (held: Held) =>
      Object.fromEntries(
        Object.entries(held).map(([moment, all]) => [
          moment,
          all.filter(({ file }) => !left.has(file)),
        ]),
      )
    await route.fulfill({
      json: { ...game, takes: without(game.takes), songs: without(game.songs) },
    })
  })
  const calls = `**${API}/games/${id}/{castings,wishes,refusals,sounds,songs}{,/**,?*}`
  await page.route(calls, async (route) => {
    const url = new URL(route.request().url())
    const [kind, ...rest] = url.pathname.split(`/games/${id}/`)[1]?.split('/') ?? []
    const method = route.request().method()
    if (kind === 'songs' && rest[1] !== 'words') return route.fallback()
    if (kind === 'sounds' && rest[1] !== 'words' && rest[1] !== 'hearings') return route.fallback()
    if (method !== 'GET') at.asked.push(`${method} ${[kind, ...rest].join('/')}`)
    if (kind === 'songs') return changedWords(route)
    if (kind === 'sounds') return rest[1] === 'hearings' ? hearingOf(route) : changedWords(route)
    if (kind === 'wishes') return wishesOf(route, rest[0])
    if (kind === 'refusals') return method === 'GET' ? items(route, at.refusals) : gone(route)
    return rest.length === 0 ? castingsOf(route, url.searchParams) : oneCasting(route, rest)
  })
  return at
}
