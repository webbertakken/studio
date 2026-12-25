import { describe, expect, it } from 'vitest'
import { docks, readSheet } from './harbourLights.fixture'
import { OtherWords, TEN } from './otherWords'

// Rules: docs/specs/010-audition/audition.md, Sounds, "Other words".

const rope = {
  name: 'Rope on wood',
  prompt: 'A wet rope thrown on planks. TrackType: SFX',
}

const asked = (far: number, heard: readonly string[] = [], change: object = {}) => {
  const sheet = readSheet(change)
  const moment = sheet.moments.find((one) => one.id === 'boat.docks')
  if (moment === undefined) throw new Error('the boat docks no more')
  return OtherWords.messages(sheet, moment, { from: rope, far, heard })[1]?.content ?? ''
}

const answer = (ideas: unknown) => ({ response: `Here: ${JSON.stringify({ ideas })}` })
const ideas = (count: number) =>
  Array.from({ length: count }, (_, index) => [`Knot ${index}`, `A knot is pulled tight, ${index}`])

describe('asking for ten other words', () => {
  it('tells the game, the moment and the sound that is liked, without the model’s own tag', () => {
    const words = asked(0.2)
    expect(words).toContain('Harbour Lights')
    expect(words).toContain('A ferry touches the quay')
    expect(words).toContain('On the screen: A small ferry against a wooden quay.')
    expect(words).toContain('0.6 seconds at most')
    expect(words).toContain('Rope on wood. It was asked for with: "A wet rope thrown on planks."')
  })

  it('asks for a sibling, a cousin or something else, by how far the slider stands', () => {
    expect([0, 0.4, 0.41, 0.75, 0.76, 1].map((far) => OtherWords.distanceOf(far).name)).toEqual([
      'The same thing, another way',
      'The same thing, another way',
      'Another thing, the same feeling',
      'Another thing, the same feeling',
      'Something else altogether',
      'Something else altogether',
    ])
    expect(asked(0)).toContain('Stay close to it')
    expect(asked(1)).toContain('Leave it behind')
  })

  it('names what the moment has already, so that none comes back', () => {
    expect(asked(0.5, ['Bell', 'Oar'])).toContain('He has these already: Bell, Oar.')
    expect(asked(0.5)).not.toContain('already')
  })

  it('says what should be heard, and that a held sound comes round', () => {
    const held = { ...docks, sound: { seconds: 6, loop: true, heard: 'a low engine' } }
    const words = asked(0.5, [], { moments: [held] })
    expect(words).toContain('What should be heard: a low engine.')
    expect(words).toContain('comes round every 6 seconds')
  })
})

describe('reading ten other words', () => {
  it('takes pairs and named fields, and asks each as the sound model wants it', () => {
    const [first, ...rest] = ideas(TEN)
    const named = { name: ` ${first?.[0]} `, prompt: first?.[1] }
    const read = OtherWords.read(answer([named, ...rest]))
    expect(read.ok && read.value).toHaveLength(TEN)
    expect(read.ok && read.value[0]).toEqual({
      name: 'Knot 0',
      prompt: 'A knot is pulled tight, 0. TrackType: SFX',
    })
  })

  it('keeps ten of an answer that holds more', () => {
    const read = OtherWords.read(answer(ideas(TEN + 3)))
    expect(read.ok && read.value).toHaveLength(TEN)
  })

  it.each([
    ['too few', answer(ideas(TEN - 1))],
    ['two of one name', answer([...ideas(TEN - 1), ['knot 1', 'A knot comes loose at last']])],
    ['no words to make a sound with', answer([...ideas(TEN - 1), ['Knot', '']])],
    ['no JSON', { response: 'I would rather not.' }],
    ['nothing', null],
  ])('refuses %s', (_, said) => {
    expect(OtherWords.read(said).ok).toBe(false)
  })
})

describe('a studio without a words model', () => {
  it('answers ten fixed ideas that read apart', () => {
    const fixed = OtherWords.fixed(rope)
    expect(new Set(fixed.map(({ name }) => name)).size).toBe(TEN)
    expect(fixed[0]?.prompt).toBe(
      'A wet rope thrown on planks. Recorded another way, number 1. TrackType: SFX',
    )
  })
})
