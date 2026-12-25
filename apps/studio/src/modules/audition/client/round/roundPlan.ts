import type { CueSheet, Moment, Scene, SpokenLine } from '../../../../shared/audition/cueSheet'
import { Decibels } from '../../../../shared/audition/ear/decibels'
import { HEARD_DB } from '../../../../shared/audition/ear/heard'
import type { PooledSound } from '../../../../shared/audition/soundChoice'

/**
 * A filmed round as it is judged whole (docs/specs/010-audition/audition.md, The round): which sounds, lines and songs
 * stand where in it, and what each place sounds like, at the game's own levels.
 */

export type Hit = Scene['hits'][number]

/** A moment and every place of the round it is heard at, in time. */
export type Lane = { readonly moment: Moment; readonly hits: readonly Hit[] }
export type Said = { readonly hit: Hit; readonly line: SpokenLine }

export type Round = {
  readonly id: string
  readonly name: string
  readonly seconds: number
  readonly film: string
  readonly sounds: readonly Lane[]
  readonly lines: readonly Said[]
  readonly songs: readonly Lane[]
}

/** What was measured of a sound: its loudness in K-weighted dB, its highest sample and how long it lasts. */
export type Measured = { readonly level: number; readonly peak: number; readonly seconds: number }

/** A sound at a place of the round. */
export type PlacedSound = {
  readonly file: string
  readonly isToday: boolean
  readonly semitones: number
  readonly stretch: number
  readonly gain: number
}

/** The language a line is written in, and is heard in here. */
export const LINE_LANGUAGE = 'en'

const inTime = (hits: readonly Hit[]): readonly Hit[] => hits.toSorted((a, b) => a.at - b.at)

/** The moments of these places, by when each is first heard. */
const lanesOf = (moments: ReadonlyMap<string, Moment>, hits: readonly Hit[]): readonly Lane[] =>
  [...Map.groupBy(hits, (hit) => hit.moment)].flatMap(([id, own]) => {
    const moment = moments.get(id)
    return moment === undefined ? [] : [{ moment, hits: own }]
  })

const roundOf = (sheet: CueSheet, scene: Scene & { readonly film: string }): Round => {
  const moments = new Map(sheet.moments.map((one) => [one.id, one]))
  const hits = inTime(scene.hits)
  const happens = hits.filter((hit) => hit.line === undefined)
  const holding = (matter: 'sound' | 'music') =>
    happens.filter((hit) => moments.get(hit.moment)?.[matter] !== undefined)
  return {
    id: scene.id,
    name: scene.name,
    seconds: scene.seconds,
    film: scene.film,
    sounds: lanesOf(moments, holding('sound')),
    lines: hits.flatMap((hit) => {
      const line = moments
        .get(hit.moment)
        ?.narration?.lines.find((one) => hit.line !== undefined && one.id === hit.line)
      return line === undefined ? [] : [{ hit, line }]
    }),
    songs: lanesOf(moments, holding('music')),
  }
}

/** The rounds that were filmed, in the game's own order. */
const of = (sheet: CueSheet): readonly Round[] =>
  sheet.scenes.flatMap((scene) => {
    const { film } = scene
    return film === undefined ? [] : [roundOf(sheet, { ...scene, film })]
  })

type Place = { readonly moment: Moment; readonly hit: Hit }

/** Every place of the round with a sound, in time. */
const placesOf = ({ sounds }: Round): readonly Place[] =>
  sounds
    .flatMap(({ moment, hits }) => hits.map((hit) => ({ moment, hit })))
    .toSorted((a, b) => a.hit.at - b.hit.at)

/** The next sound of the round from a second on, or the one before it; the last one stays the last. */
const beside = (round: Round, at: number, by: 1 | -1): Place | null => {
  const places = placesOf(round)
  const next =
    by === 1
      ? (places.find(({ hit }) => hit.at > at) ?? places.at(-1))
      : (places.findLast(({ hit }) => hit.at < at) ?? places[0])
  return next ?? null
}

/** How loud the game plays a moment, in K-weighted dB: as its sheet says, else as today's sound is. */
const levelOf = ({ sound }: Moment, measured: (file: string) => Measured | null): number => {
  if (sound?.level !== undefined) return sound.level
  const [now] = sound?.now ?? []
  const today = now === undefined ? null : measured(now.src)
  return now === undefined || today === null
    ? HEARD_DB
    : today.level + Decibels.ofAmplitude(now.gain)
}

/** What is heard at one of a lane's places: the pool in turn, or today's while nothing is chosen; null for silence. */
const soundOf = (
  { moment, hits }: Lane,
  turn: number,
  pool: readonly PooledSound[],
  measured: (file: string) => Measured | null,
): PlacedSound | null => {
  const hit = hits[turn]
  if (hit === undefined) return null
  const chosen = pool[turn % Math.max(1, pool.length)]
  if (chosen !== undefined) {
    const take = measured(chosen.take)
    if (take === null) return null
    const raised = Decibels.toAmplitude(levelOf(moment, measured) - take.level) * chosen.gain
    return {
      file: chosen.take,
      isToday: false,
      semitones: chosen.semitones + hit.semitones,
      stretch: chosen.stretch,
      gain: Math.min(raised, 1 / Math.max(take.peak, 1e-6)) * hit.gain,
    }
  }
  const today = moment.sound?.now ?? []
  const now = today[turn % Math.max(1, today.length)]
  return now === undefined
    ? null
    : {
        file: now.src,
        isToday: true,
        semitones: now.semitones + hit.semitones,
        stretch: now.stretch,
        gain: now.gain * hit.gain,
      }
}

export const RoundPlan = { of, placesOf, beside, soundOf } as const
