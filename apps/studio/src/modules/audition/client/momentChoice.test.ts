// Rules: audition.md, Sounds: the pool holds 1 to 8 sounds, a change opens a settled moment again, and a sound bent a
// little is there at once.
import { describe, expect, it } from 'vitest'
import { MORE_MOST, SoundChoice } from '../../../shared/audition/soundChoice'
import { MomentChoice } from './momentChoice'

const knot = {
  take: `${'a'.repeat(64)}.wav`,
  name: 'Knot on wood',
  semitones: 0,
  stretch: 1,
  gain: 1,
}
const gull = { ...knot, take: `${'b'.repeat(64)}.wav`, name: 'Gull' }

const filled = (count: number) =>
  Array.from({ length: count }, (_, index) => ({ ...knot, semitones: index })).reduce(
    (choice, sound) => MomentChoice.press(choice, sound).choice,
    SoundChoice.none,
  )

describe('the pool of a moment', () => {
  it('takes the sound in hand in, and lets it out again with the same press', () => {
    const { choice } = MomentChoice.press(SoundChoice.none, knot)
    expect(choice.pool).toEqual([expect.objectContaining(knot)])
    expect(MomentChoice.press(choice, knot).choice.pool).toEqual([])
  })

  it('holds one take twice when it is bent another way', () => {
    const { choice } = MomentChoice.press(SoundChoice.none, knot)
    const both = MomentChoice.press(choice, { ...knot, semitones: 3 }).choice
    expect(both.pool.map((one) => one.semitones)).toEqual([0, 3])
    expect(SoundChoice.saved.safeParse(both).success).toBe(true)
  })

  it('refuses a ninth in words and changes nothing', () => {
    const full = filled(8)
    const { choice, refusal } = MomentChoice.press(full, gull)
    expect(choice).toBe(full)
    expect(refusal).toBe('A moment holds at most 8 sounds. Take one out first.')
  })

  it('is opened again by any change to it', () => {
    const settled = MomentChoice.settle(filled(2), null)
    expect(settled.settled).toBe(true)
    expect(MomentChoice.press(settled, gull).choice.settled).toBe(false)
    expect(MomentChoice.takeOut(settled, settled.pool[0]!.id).settled).toBe(false)
  })
})

describe('settling a moment', () => {
  it('takes the sound in hand when nothing was chosen, and is not possible with none', () => {
    expect(MomentChoice.settle(SoundChoice.none, gull)).toMatchObject({
      pool: [gull],
      settled: true,
    })
    expect(MomentChoice.settle(SoundChoice.none, null)).toBe(SoundChoice.none)
  })
})

describe('a sound bent a little', () => {
  it('gives ten that differ from it and from one another, named by what was done', () => {
    for (const far of [0, 0.5, 1]) {
      const ten = MomentChoice.bend(SoundChoice.none, knot, far).choice.more
      const ways = new Set(ten.map((one) => `${one.semitones}/${one.stretch}`))
      expect(ways.size).toBe(10)
      expect(ways.has('0/1')).toBe(false)
      expect(ten[0]!.name).toBe('Knot on wood, higher')
      expect(SoundChoice.saved.safeParse({ ...SoundChoice.none, more: ten }).success).toBe(true)
    }
  })

  it('says which of a row are bent less than the others', () => {
    const { more } = MomentChoice.bend(SoundChoice.none, knot, 0.4).choice
    expect(more.map((one) => one.name.replace('Knot on wood, ', ''))).toEqual([
      'higher',
      'lower',
      'shorter',
      'longer',
      'bit higher, shorter',
      'bit lower, longer',
      'higher, longer',
      'lower, shorter',
      'bit higher, longer',
      'bit lower, shorter',
    ])
  })

  it('goes further as the slider does', () => {
    const reach = (far: number) =>
      Math.max(
        ...MomentChoice.bend(SoundChoice.none, knot, far).choice.more.map((one) =>
          Math.abs(one.semitones),
        ),
      )
    expect([reach(0), reach(1)]).toEqual([1, 7])
  })

  it('stands up to thirty under the thirty, and refuses more in words', () => {
    const thirty = [0, 1, 2].reduce(
      (choice, round) => MomentChoice.bend(choice, round === 1 ? gull : knot, round / 2).choice,
      SoundChoice.none,
    )
    expect(thirty.more).toHaveLength(MORE_MOST)
    const { choice, refusal } = MomentChoice.bend(thirty, gull, 0.3)
    expect(choice).toBe(thirty)
    expect(refusal).toBe('Thirty more stand here already. Clear a row first.')
  })
})
