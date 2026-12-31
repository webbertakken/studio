import type { Item, Play, Played, Word } from '../../../shared/games/gamesApi'

/** Looking for the places where two pictures differ (docs/specs/011-games/games.md, What a person can play). */

/** A press finds a place within its ring and a fifth past it (default). */
const REACH = 1.2
/** How near a mark a press takes that mark away again, in hundredths of the width (default). */
const NEAR_A_MARK = 4

/** A spot of a picture, in hundredths of its width and of its height. */
export type Spot = { readonly x: number; readonly y: number }
/** The first picture, as it was, or the second, as it became. */
export type Side = 0 | 1
type Mark = Played['wrong'][number]

export type Playing = {
  /** After how many seconds each place was found; null while it was not. */
  readonly found: readonly (number | null)[]
  /** Whether the places that were left were shown. */
  readonly isShown: boolean
  readonly hints: number
  readonly missed: number
  readonly wrong: readonly Mark[]
}

/** How far apart two spots are, in hundredths of the width. */
const between = (one: Spot, other: Spot, ratio: number): number =>
  Math.hypot(one.x - other.x, (one.y - other.y) / ratio)

const begin = ({ rings }: Play): Playing => ({
  found: rings.map(() => null),
  isShown: false,
  hints: 0,
  missed: 0,
  wrong: [],
})

const left = ({ found }: Playing): readonly number[] =>
  found.flatMap((after, place) => (after === null ? [place] : []))

const isOver = (playing: Playing): boolean => playing.isShown || left(playing).length === 0

type Pressed = { readonly playing: Playing; readonly became: 'found' | 'again' | 'missed' }

/** What a press on either picture does: of two places that both reach it, the one not found yet, then the nearest. */
const press = (playing: Playing, { rings, ratio }: Play, spot: Spot, seconds: number): Pressed => {
  const reached = rings
    .map(([x, y, r], place) => ({ place, away: between({ x, y }, spot, ratio) / (r * REACH) }))
    .filter(({ away }) => away <= 1)
    .toSorted((one, other) => one.away - other.away)
  if (reached.length === 0)
    return { playing: { ...playing, missed: playing.missed + 1 }, became: 'missed' }
  const fresh = reached.find(({ place }) => playing.found[place] === null)
  if (!fresh) return { playing, became: 'again' }
  const found = playing.found.with(fresh.place, Math.round(seconds))
  return { playing: { ...playing, found }, became: 'found' }
}

/** Marks a spot that looked wrong, or takes away the mark that is there. */
const mark = (playing: Playing, { ratio }: Play, side: Side, spot: Spot): Playing => {
  const isThere = ([on, x, y]: Mark) => on === side && between({ x, y }, spot, ratio) < NEAR_A_MARK
  const rest = playing.wrong.filter((one) => !isThere(one))
  const wrong =
    rest.length < playing.wrong.length
      ? rest
      : [...playing.wrong, [side, spot.x, spot.y] satisfies Mark].slice(-12)
  return { ...playing, wrong }
}

/** The next place to hint at: each hint at another one that is left. */
const hint = (playing: Playing): { readonly playing: Playing; readonly place: number | null } => {
  const open = left(playing)
  return {
    playing: { ...playing, hints: playing.hints + 1 },
    place: open[playing.hints % Math.max(1, open.length)] ?? null,
  }
}

const played = ({ found, hints, missed, wrong }: Playing): Played => ({
  found: [...found],
  hints: Math.min(hints, 999),
  missed: Math.min(missed, 999),
  wrong: [...wrong],
})

export const Playing = {
  begin,
  left,
  isOver,
  press,
  mark,
  hint,
  show: (playing: Playing): Playing => ({ ...playing, isShown: true }),
  played,
} as const

/** What there is to play at an item, and at which stop. */
export const playOf = ({ results }: Item): { readonly stop: string; readonly play: Play } | null =>
  results.flatMap(({ stop, play }) => (play ? [{ stop, play }] : []))[0] ?? null

/** Whether a word is of what stands now: a verdict on what stood before says nothing about it. */
export const isOfNow = ({ kind, at }: Pick<Word, 'kind' | 'at'>, play: Play | undefined): boolean =>
  kind !== 'verdict' || play === undefined || Date.parse(at) >= Date.parse(play.at)
