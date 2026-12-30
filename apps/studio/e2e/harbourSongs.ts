// Harbour Lights with castings of songs, for the end-to-end test of Audition's Music: every song is really there, and what
// castings answer is told by the test (harbourGame.ts).
import type { APIRequestContext } from '@playwright/test'
import { expect } from '@playwright/test'
import type { NewSong } from '../src/shared/audition/auditionApi'
import { Wav } from '../src/shared/audition/ear/wav'
import { sheetOf } from '../src/shared/audition/harbourLights.fixture'
import type { CastingLine, WholeCasting } from '../src/shared/casting/castingApi'

const API = '/api/v1/audition'
const RATE = 8000
const SECONDS = 40
const BARS = 80

/** Where in it a song is loudest, as a part of it: elsewhere for each. */
const loudestAt = (nth: number): number => 0.3 + (nth % 5) * 0.1

/** Two notes that swell once. */
const hummed = (nth: number): Buffer =>
  Buffer.from(
    Wav.write({
      rate: RATE,
      samples: Float32Array.from({ length: RATE * SECONDS }, (_, index) => {
        const at = index / RATE
        const swell = 0.2 + 0.6 * Math.exp(-(((at / SECONDS - loudestAt(nth)) / 0.08) ** 2))
        const note = 110 * 2 ** (((nth * 5) % 12) / 12)
        return (
          swell *
          0.5 *
          (Math.sin(at * 2 * Math.PI * note) + Math.sin(at * 2 * Math.PI * note * 1.5))
        )
      }),
    }),
  )

/** Some as long as a writer makes them, so that a page is tried with more than two words. */
export const SONG_TITLES = [
  'Low Tide',
  'The Last Ferry Home Before the Fog',
  'Lanterns on the Water',
  'Slack Rope',
  'Half Past the Fog',
  'Quay Eleven',
  'Salt and Copper',
  'Where the Pilot Sleeps',
  'Undertow',
  'A Bell Left Out in the Rain',
  'Harbour Dues',
  'Night Pilot',
] as const

const HEARD = [
  'An accordion and a round bass walk at an even pace, far back in a wide and wooden room, with no melody on top.',
  'A felt piano repeats two chords over tape hiss.',
  'Long, soft pads swell and fade into each other, and a low bell tolls once in a while, always from the same side.',
  'A plucked bass and brushes, close by and dry.',
] as const

type Filed = Pick<NewSong, 'title' | 'prompt' | 'seconds' | 'level' | 'shape'> & {
  readonly about: string
  readonly file: string
}

export type SongGame = {
  readonly id: string
  readonly key: string
  /** Twelve songs that lie in the game; the first eight are what a casting found. */
  readonly found: readonly Filed[]
}

type Pushed = {
  readonly change?: object
  readonly files?: Readonly<Record<string, string>>
  readonly upload?: (key: string) => Promise<void>
}

/** The game with twelve songs at the harbour. */
export const songGame = async (
  request: APIRequestContext,
  { change, files = {}, upload = async () => {} }: Pushed = {},
): Promise<SongGame> => {
  const added = await request.post(`${API}/games`, { data: { name: 'Harbour Lights' } })
  const { game, key } = (await added.json()) as { game: { id: string }; key: string }
  await upload(key)
  const { moments, ...sheet } = sheetOf(change)
  const pushed = await request.post(`${API}/push`, {
    headers: { authorization: `Bearer ${key}` },
    data: {
      sheet: {
        ...sheet,
        moments:
          change === undefined
            ? moments.map((moment) => {
                const { picture: _, ...rest } = { picture: undefined, ...moment }
                return rest
              })
            : moments,
      },
      files,
    },
  })
  expect(pushed.ok(), await pushed.text()).toBe(true)
  const found: Filed[] = []
  // One after the other, as a page shows them in the order they came.
  for (const [nth, title] of SONG_TITLES.entries()) {
    const song = {
      title,
      about: `${60 + nth * 6} beats a minute · ${'CDEFGAB'.charAt(nth % 7)} minor`,
      prompt: `Slow, dark and warm: ${title}. A soft accordion holds two chords far back in a wide room, close to the water. A round bass repeats one note under it.`,
      seconds: SECONDS,
      level: -22,
      shape: Array.from({ length: BARS }, (_, bar) =>
        Math.round(20 + 80 * Math.exp(-(((bar / BARS - loudestAt(nth)) / 0.08) ** 2))),
      ),
    }
    const filed = await request.post(`${API}/games/${game.id}/songs`, {
      multipart: {
        song: JSON.stringify({
          moment: 'harbour',
          ...song,
          model: 'ace-music-v1-flash',
          seed: nth,
        }),
        file: { name: 'song.wav', mimeType: 'audio/wav', buffer: hummed(nth) },
      },
    })
    expect(filed.ok(), await filed.text()).toBe(true)
    found.push({ ...song, file: ((await filed.json()) as { file: string }).file })
  }
  return { id: game.id, key, found }
}

/** A casting of the harbour's songs that found so many of them, the best first. */
export const songCastingOf = (
  { found }: Pick<SongGame, 'found'>,
  count: number,
  change: Partial<CastingLine> = {},
): CastingLine => ({
  id: 'songs-1',
  moment: 'harbour',
  subject: 'music',
  inFront: 5,
  state: 'done',
  says: `${count} songs of ${count + 6} that were good enough`,
  waits: null,
  why: null,
  wishes: [],
  secondsLeft: null,
  made: 20,
  good: count + 6,
  shortlist: found.slice(0, count).map(({ file, title, prompt }, index) => ({
    take: `${index < 5 ? 1 : 2}${'abcd'.charAt(index % 4)}-${(index % 3) + 1}`,
    file,
    name: title,
    prompt,
    idea: `1${'abcd'.charAt(index % 4)}`,
    rank: index + 1,
    fit: 0.93 - index * 0.04,
    best: [
      { ask: 'Does it stay in the background from beginning to end?', wants: 'yes' },
      { ask: 'Is there a voice in it, sung or spoken?', wants: 'no' },
    ],
    worst: { ask: 'Does it sound like a harbour at night, wide and a little cold?', wants: 'yes' },
    heard: HEARD[index % HEARD.length] ?? 'A slow song.',
    change:
      index % 3 === 0
        ? 'Let the accordion rest longer between its chords'
        : 'A softer attack on the bass',
  })),
  suggests: ['Let the accordion rest longer', 'A softer bass', 'Fewer bells'],
  startedAt: '2026-12-30T01:00:00.000Z',
  endedAt: '2026-12-30T01:21:00.000Z',
  ...change,
})

/** All of it: two passes, what stands in the shortlist, and what was left out with its reasons. */
export const wholeSongsOf = (game: Pick<SongGame, 'found'>, line: CastingLine): WholeCasting => {
  const listed = new Map(line.shortlist.map((one) => [one.file, one.take]))
  const ideas = ['Rope and tide', 'Fog bank', 'Lamplight', 'Iron and brass'].map((name, index) => ({
    id: `1${'abcd'.charAt(index)}`,
    name,
    prompt: `${name}: slow and warm, far back in a wide room.`,
    from: null,
  }))
  return {
    ...line,
    brief: '',
    questions: [],
    judge: 'fake-judge',
    passes: [
      { ideas, ready: 11, gated: 1, lost: 0 },
      {
        ideas: ideas.map((idea) => ({ ...idea, id: idea.id.replace('1', '2'), from: idea.id })),
        ready: 8,
        gated: 0,
        lost: 0,
      },
    ],
    takes: [
      ...game.found.map(({ file, seconds, level, about, shape }, index) => ({
        id: listed.get(file) ?? `${['1a', '1c', '2b'][index % 3]}-${index}`,
        idea: ['1a', '1c', '2b'][index % 3] ?? '1a',
        file,
        seconds,
        isListed: listed.has(file),
        left: listed.has(file)
          ? null
          : index % 2 === 0
            ? 'too like Low Tide'
            : 'weak: Does it stay in the background from beginning to end?',
        answers: null,
        heard: null,
        change: null,
        song: { level, about, shape: [...shape] },
      })),
      {
        id: '1d-3',
        idea: '1d',
        file: null,
        seconds: null,
        isListed: false,
        left: 'its loop jumps',
        answers: null,
        heard: null,
        change: null,
        song: null,
      },
    ],
  }
}
