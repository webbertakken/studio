// Rules: audition.md, The round: every sound, line and song in its place, today's or what was chosen, at the game's own
// levels; a moment without a choice has today's sound.
import { describe, expect, it } from 'vitest'
import { Decibels } from '../../../../shared/audition/ear/decibels'
import { HEARD_DB } from '../../../../shared/audition/ear/heard'
import { docks, harbour, lamp, readSheet } from '../../../../shared/audition/harbourLights.fixture'
import type { PooledSound } from '../../../../shared/audition/soundChoice'
import { type Measured, RoundPlan } from './roundPlan'

const rope = { src: 'now/rope.mp3', gain: 0.5, semitones: 2, stretch: 1 }
const moments = [
  { ...harbour, music: { ...harbour.music, now: [{ src: 'songs/night.mp3', title: 'Low tide' }] } },
  { ...lamp, sound: { ...lamp.sound, level: -20 } },
  { ...docks, sound: { ...docks.sound, now: [rope] } },
]
const evening = {
  id: 'evening',
  name: 'An evening',
  seconds: 40,
  film: 'scenes/evening.mp4',
  hits: [
    { at: 0, moment: 'harbour' },
    { at: 9, moment: 'boat.docks', semitones: 3, gain: 0.5 },
    { at: 3, moment: 'boat.docks' },
    { at: 4, moment: 'boat.docks', line: 'docks.a' },
    { at: 12, moment: 'lamp.lit' },
  ],
}
const silentScene = { id: 'plan', name: 'Not filmed yet', seconds: 5, hits: [] }
const sheet = readSheet({ moments, scenes: [silentScene, evening] })
const [round] = RoundPlan.of(sheet)
if (round === undefined) throw new Error('no round')

const chosen = (take: string, change: Partial<PooledSound> = {}): PooledSound => ({
  id: take,
  take,
  name: take,
  semitones: 0,
  stretch: 1,
  gain: 1,
  ...change,
})

const loud: Readonly<Record<string, Measured>> = {
  'now/rope.mp3': { level: -20, peak: 0.5, seconds: 1 },
  a: { level: -26, peak: 0.4, seconds: 1 },
  b: { level: -40, peak: 0.9, seconds: 1 },
}
const measured = (file: string) => loud[file] ?? null

const soundAt = (moment: string, turn: number, pool: readonly PooledSound[]) => {
  const lane = round.sounds.find((one) => one.moment.id === moment)
  if (lane === undefined) throw new Error(`no lane ${moment}`)
  return RoundPlan.soundOf(lane, turn, pool, measured)
}

describe('a round of a game', () => {
  it('is every scene that was filmed', () => {
    expect(RoundPlan.of(sheet).map((one) => one.id)).toEqual(['evening'])
  })

  it('lays the sounds in rows by when each is first heard, apart from the lines and the songs', () => {
    expect(round.sounds.map((lane) => [lane.moment.id, lane.hits.map((hit) => hit.at)])).toEqual([
      ['boat.docks', [3, 9]],
      ['lamp.lit', [12]],
    ])
    expect(round.lines.map(({ hit, line }) => [hit.at, line.words['en']])).toEqual([
      [4, 'Home, and dry. Mostly dry.'],
    ])
    expect(round.songs.map((lane) => lane.moment.id)).toEqual(['harbour'])
  })

  it('walks from one sound to the next, and stays at the ends', () => {
    const from = (at: number, by: 1 | -1) => RoundPlan.beside(round, at, by)?.hit.at
    expect([from(0, 1), from(3, 1), from(3.4, 1), from(12, 1)]).toEqual([3, 9, 9, 12])
    expect([from(12, -1), from(9, -1), from(7, -1), from(1, -1)]).toEqual([9, 3, 3, 3])
  })
})

describe('what a place of the round sounds like', () => {
  it("is today's sound as the game plays it while nothing is chosen", () => {
    expect(soundAt('boat.docks', 1, [])).toEqual({
      file: 'now/rope.mp3',
      isToday: true,
      semitones: 5,
      stretch: 1,
      gain: 0.25,
    })
  })

  it('is the chosen sounds in turn, each as loud as the one it replaces', () => {
    const pool = [chosen('a'), chosen('b', { semitones: -1, stretch: 1.5, gain: 0.5 })]
    const first = soundAt('boat.docks', 0, pool)
    expect(first).toMatchObject({ file: 'a', isToday: false, semitones: 0, stretch: 1 })
    // Today's is -20 dB at half its size: -26 dB, as loud as the take already is.
    expect(first?.gain).toBeCloseTo(Decibels.toAmplitude(-26.02 + 26), 3)
    const second = soundAt('boat.docks', 1, pool)
    expect(second).toMatchObject({ file: 'b', semitones: 2, stretch: 1.5 })
    // Raising it by 14 dB would pass what a speaker can say, so it stops at its peak; the place plays it at half.
    expect(second?.gain).toBeCloseTo((1 / 0.9) * 0.5, 3)
  })

  it('takes the level the sheet names before the one of today', () => {
    expect(soundAt('lamp.lit', 0, [chosen('a')])?.gain).toBeCloseTo(Decibels.toAmplitude(6), 3)
  })

  it('stands at the loudness of every choice where the game has no sound yet', () => {
    const bare = readSheet({ moments: [lamp], scenes: [{ ...evening, hits: [evening.hits[4]] }] })
    const lane = RoundPlan.of(bare)[0]?.sounds[0]
    if (lane === undefined) throw new Error('no lane')
    expect(RoundPlan.soundOf(lane, 0, [], measured)).toBeNull()
    expect(RoundPlan.soundOf(lane, 0, [chosen('a')], measured)?.gain).toBeCloseTo(
      Decibels.toAmplitude(HEARD_DB + 26),
      3,
    )
  })

  it('is nothing while a sound cannot be had', () => {
    expect(soundAt('boat.docks', 0, [chosen('lost')])).toBeNull()
  })
})
