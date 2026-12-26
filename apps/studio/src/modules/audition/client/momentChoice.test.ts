// Rules: audition.md, Sounds: the pool holds 1 to 8 sounds, a change opens a settled moment again, and a sound bent a
// little is there at once.
import { describe, expect, it } from 'vitest'
import { SoundChoice, type SoundRow } from '../../../shared/audition/soundChoice'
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
  const asked = (far: number, from: Partial<typeof knot> = {}, id = 'row'): SoundRow => {
    const { take, name, semitones, stretch } = { ...knot, ...from }
    return { id, way: 'bend', from: name, source: { take, semitones, stretch }, far, at: 1 }
  }
  const tenOf = (far: number, from: Partial<typeof knot> = {}) =>
    MomentChoice.bend(SoundChoice.none, asked(far, from), 'Knot on wood').more

  it('gives ten that differ from it and from one another, named by what was done', () => {
    for (const far of [0, 0.5, 1]) {
      const ten = tenOf(far)
      const ways = new Set(ten.map((one) => `${one.semitones}/${one.stretch}`))
      expect(ways.size).toBe(10)
      expect(ways.has('0/1')).toBe(false)
      expect(ten[0]!.name).toBe('Knot on wood, higher')
      expect(ten[0]!.row).toEqual(asked(far))
    }
  })

  it('says which of a row are bent less than the others', () => {
    expect(tenOf(0.4).map((one) => one.name.replace('Knot on wood, ', ''))).toEqual([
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
    const reach = (far: number) => Math.max(...tenOf(far).map((one) => Math.abs(one.semitones)))
    expect([reach(0), reach(1)]).toEqual([1, 7])
  })

  it('goes on from a sound that is bent already, and names only the last step', () => {
    const [higher, lower] = tenOf(0, { name: 'Knot on wood, higher', semitones: 4, stretch: 1.2 })
    expect(higher).toMatchObject({ semitones: 5, stretch: 1.2, name: 'Knot on wood, higher' })
    expect(lower).toMatchObject({ semitones: 3, stretch: 1.2, name: 'Knot on wood, lower' })
  })

  it('has ten apart from it and from one another wherever it stands, and may be saved', () => {
    for (const far of [0, 0.2, 0.5, 0.8, 1])
      for (const semitones of [-12, -11, -5, 0, 7, 12])
        for (const stretch of [0.5, 0.55, 0.88, 1, 1.37, 1.95, 2]) {
          const ten = tenOf(far, { semitones, stretch })
          const ways = new Set(ten.map((one) => `${one.semitones}/${one.stretch}`))
          expect(ways.size).toBe(10)
          expect(ways.has(`${semitones}/${stretch}`)).toBe(false)
          expect(ten.every((one) => one.name.length > 'Knot on wood, '.length)).toBe(true)
          expect(SoundChoice.saved.safeParse({ ...SoundChoice.none, more: ten }).success).toBe(true)
        }
  })

  it('is refined a hundred times over, and every row stays', () => {
    let choice = SoundChoice.none
    let from: Partial<typeof knot> = {}
    for (let round = 0; round < 100; round += 1) {
      choice = MomentChoice.bend(choice, asked(0.3, from, `row${round}`), 'Knot on wood')
      from = { ...choice.more.at(round % 2 === 0 ? -10 : -7)! }
    }
    expect(choice.more).toHaveLength(1000)
    expect(SoundChoice.saved.safeParse(choice).success).toBe(true)
  })

  it('goes away by its row, and stays in the pool', () => {
    const one = MomentChoice.bend(SoundChoice.none, asked(0.3), knot.name)
    const two = MomentChoice.bend(one, asked(0.3, gull, 'next'), gull.name)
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
