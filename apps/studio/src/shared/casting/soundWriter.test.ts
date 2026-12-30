import { describe, expect, it } from 'vitest'
import { docks, lamp, readSheet } from '../audition/harbourLights.fixture'
import { JudgeLimits } from '../types/audioJudge'
import type { HeardIdea } from './castingWriter'
import { SoundBrief } from './soundBrief'
import { SoundWriter } from './soundWriter'

const briefOf = (since: Parameters<typeof SoundBrief.of>[2] = {}, sheet = readSheet()) => {
  const [moment] = sheet.moments
  const brief = moment === undefined ? null : SoundBrief.of(sheet, moment, since)
  if (brief === null) throw new Error('no sound')
  return brief
}
const answer = (value: unknown) => ({ response: JSON.stringify(value) })
const texts = (count: number, words: string) =>
  Array.from({ length: count }, (_, index) => `${words} ${index + 1}`)

describe('the brief of a moment', () => {
  it('says the game, the moment, how often and how long it is heard', () => {
    const words = SoundBrief.words(briefOf())

    expect(words).toContain('Harbour Lights. Ferries come in at night')
    expect(words).toContain('A ferry touches the quay')
    expect(words).toContain('8 times a night, 14 at most')
    expect(words).toContain('0.6 seconds at most')
  })

  it('ends with the wishes, the newest last, whatever the length of the sheet', () => {
    const long = 'a'.repeat(1_200)
    const sheet = readSheet({
      about: long,
      sound: long,
      moments: [{ ...docks, when: long, sound: { ...docks.sound, heard: long, hint: long } }],
    })
    const wishes = ['drier, less metal', 'softer']
    const refused = [{ name: 'Iron clank', why: 'ugly' }]

    const words = SoundBrief.words(briefOf({ wishes, refused, liked: ['Knot on wood'] }, sheet))

    expect(words.length).toBeLessThanOrEqual(JudgeLimits.brief)
    expect(words.endsWith('- drier, less metal\n- softer')).toBe(true)
    expect(words).toContain('Iron clank (ugly)')
    expect(words).toContain('He likes: Knot on wood')
  })

  it('names the moments of its family, and is none without a sound', () => {
    const near = (id: string, name: string) => ({
      ...lamp,
      id,
      name,
      sound: { seconds: 1, family: 'ropes' },
    })
    const sheet = readSheet({ moments: [near('a', 'A rope'), near('b', 'A chain')] })
    const [silent] = readSheet().moments.filter((one) => one.sound === undefined)

    expect(briefOf({}, sheet).family).toEqual(['A chain'])
    expect(silent && SoundBrief.of(readSheet(), silent)).toBeNull()
  })
})

describe('the questions of a casting', () => {
  const read = SoundWriter.questions(briefOf()).read
  const whole = {
    listen: texts(8, 'Is it dry'),
    never: texts(2, 'Is there a voice'),
    captions: ['a dry knock on wood'],
  }

  it('are eight that want yes and two that want no, each with an id', () => {
    const asked = read(answer(whole))

    expect(asked.ok && asked.value.questions.map(({ id, wants }) => `${id} ${wants}`)).toEqual([
      ...texts(8, '').map((_, index) => `q${index + 1} yes`),
      'q9 no',
      'q10 no',
    ])
  })

  it.each([
    ['too few', { ...whole, listen: whole.listen.slice(1) }],
    ['one asked twice', { ...whole, listen: [...whole.listen.slice(1), 'IS IT DRY 2'] }],
    ['one too long', { ...whole, never: ['Is it'.repeat(80), 'Is there a voice?'] }],
    ['no captions', { ...whole, captions: [] }],
    ['no JSON', 'I cannot do that'],
  ])('do not read with %s', (_, value) => {
    expect(read(answer(value)).ok).toBe(false)
  })
})

describe('the ideas of a casting', () => {
  it('are eight apart, each tagged as the sound model is asked', () => {
    const { read } = SoundWriter.ideas(briefOf())
    const eight = texts(8, 'Rope').map((name) => [name, `${name} thrown on wet planks.`])

    const ideas = read(answer({ ideas: eight }))

    expect(ideas.ok && ideas.value).toHaveLength(8)
    expect(ideas.ok && ideas.value[0]?.prompt).toBe('Rope 1 thrown on wet planks. TrackType: SFX')
    expect(read(answer({ ideas: [...eight.slice(1), eight[1]] })).ok).toBe(false)
  })

  it('begin at the sound in hand when there is one', () => {
    const from = { name: 'Knot on wood', prompt: 'A knot hits a plank. TrackType: SFX' }

    const { messages } = SoundWriter.ideas(briefOf({ from }))

    expect(messages[1]?.content).toContain(
      'Knot on wood. It was asked for with: "A knot hits a plank."',
    )
  })
})

describe('the words of one sound changed by a wish', () => {
  const from = { name: 'Knot on wood', prompt: 'A knot hits a plank. TrackType: SFX' }
  const { messages, read } = SoundWriter.changing(briefOf(), from, 'drier, less metal')

  it('are asked for with what they were and the wish', () => {
    expect(messages[1]?.content).toContain('"A knot hits a plank."')
    expect(messages[1]?.content).toContain('He wishes: drier, less metal')
  })

  it('read as one name and one prompt', () => {
    expect(read(answer({ name: 'Dry knot', prompt: 'A dry knot hits a plank' }))).toEqual({
      ok: true,
      value: { name: 'Dry knot', prompt: 'A dry knot hits a plank. TrackType: SFX' },
    })
    expect(read(answer({ name: 'Dry knot' })).ok).toBe(false)
  })
})

describe('an idea written anew', () => {
  const heard: HeardIdea = {
    id: '1a',
    name: 'Knot on wood',
    prompt: 'A knot hits a plank. TrackType: SFX',
    keep: ['Is it dry?'],
    repair: ['Is it heavy?'],
    notes: ['Make the tail shorter.'],
  }
  const { read, messages } = SoundWriter.rewriting(briefOf(), [heard])

  it('is asked with its whole words, what to keep, what to repair and the notes', () => {
    const words = messages[1]?.content ?? ''

    for (const part of [
      'A knot hits a plank.',
      'Is it dry?',
      'Is it heavy?',
      'Make the tail shorter.',
    ])
      expect(words).toContain(part)
  })

  it('is read by the id of what it was; a stranger and a longer one are left out', () => {
    const long = 'A heavy knot '.repeat(20)

    const one = read(
      answer({
        ideas: [
          ['1a', 'Wet knot', 'A wet knot hits a plank'],
          ['9z', 'No', 'Nothing that was asked'],
        ],
      }),
    )

    expect(one.ok && [...one.value]).toEqual([
      ['1a', { name: 'Wet knot', prompt: 'A wet knot hits a plank. TrackType: SFX' }],
    ])
    expect(read(answer({ ideas: [['1a', 'Long knot', long]] })).ok).toBe(false)
  })
})
