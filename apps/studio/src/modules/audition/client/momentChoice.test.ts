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
  const at = (far: number, row = 'row', underway = 0) => ({ far, row, underway })

  it('gives ten that differ from it and from one another, named by what was done', () => {
    for (const far of [0, 0.5, 1]) {
      const ten = MomentChoice.bend(SoundChoice.none, knot, at(far)).choice.more
      const ways = new Set(ten.map((one) => `${one.semitones}/${one.stretch}`))
      expect(ways.size).toBe(10)
      expect(ways.has('0/1')).toBe(false)
      expect(ten[0]!.name).toBe('Knot on wood, higher')
      expect(SoundChoice.saved.safeParse({ ...SoundChoice.none, more: ten }).success).toBe(true)
    }
  })

  it('says which of a row are bent less than the others', () => {
    const { more } = MomentChoice.bend(SoundChoice.none, knot, at(0.4)).choice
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
        ...MomentChoice.bend(SoundChoice.none, knot, at(far)).choice.more.map((one) =>
          Math.abs(one.semitones),
        ),
      )
    expect([reach(0), reach(1)]).toEqual([1, 7])
  })

  it('stands up to thirty under the thirty, and refuses more in words', () => {
    const thirty = [0, 1, 2].reduce(
      (choice, round) =>
        MomentChoice.bend(choice, round === 1 ? gull : knot, at(round / 2, `row${round}`)).choice,
      SoundChoice.none,
    )
    expect(thirty.more).toHaveLength(MORE_MOST)
    const { choice, refusal } = MomentChoice.bend(thirty, gull, at(0.3))
    expect(choice).toBe(thirty)
    expect(refusal).toBe('Thirty more stand here already. Clear a row first.')
  })

  it('leaves room for the sounds that are still being made', () => {
    const { choice } = MomentChoice.bend(SoundChoice.none, knot, at(0.3))
    expect(MomentChoice.bend(choice, gull, at(0.3, 'next', 10)).refusal).toBeNull()
    expect(MomentChoice.bend(choice, gull, at(0.3, 'next', 11)).refusal).toContain('Clear a row')
  })

  it('goes away by its row, and stays in the pool', () => {
    const one = MomentChoice.bend(SoundChoice.none, knot, at(0.3)).choice
    const two = MomentChoice.bend(one, gull, at(0.3, 'next')).choice
    const [bent] = two.more
    const chosen = MomentChoice.press(two, { ...bent!, gain: 1 }).choice
    const left = MomentChoice.clearRow(chosen, 'row')
    expect(new Set(left.more.map((sound) => sound.row.id))).toEqual(new Set(['next']))
    expect(left.pool).toHaveLength(1)
  })
})

describe('a sound that was just made', () => {
  const made = {
    ...knot,
    id: 'row.3',
    name: 'Oar on a rail',
    row: { id: 'row', way: 'words' as const, from: knot.name },
  }

  it('stands under the thirty once, however often it comes', () => {
    const { gain: _, ...sound } = made
    const once = MomentChoice.add(SoundChoice.none, sound)
    expect(once.more).toEqual([sound])
    expect(MomentChoice.add(once, sound)).toBe(once)
    expect(SoundChoice.saved.safeParse(once).success).toBe(true)
  })
})
