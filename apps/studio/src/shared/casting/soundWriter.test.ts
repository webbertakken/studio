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
/** What a words model answers: lines of text. */
const answer = (...lines: readonly string[]) => ({ response: lines.join('\n') })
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
    expect(words).toContain('and is none of them: Knot on wood')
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
  const listen = texts(8, 'YES: Is it dry').map((line) => `${line}?`)
  const never = ['NO: Is there a voice?', 'NO: Is there music?']
  const wanted = 'SOUND: a dry knock on wood'

  it('are eight that want yes and two that want no, each with an id', () => {
    const asked = read(answer(...listen, ...never, wanted))

    expect(asked.ok && asked.value.questions.map(({ id, wants }) => `${id} ${wants}`)).toEqual([
      ...texts(8, '').map((_, index) => `q${index + 1} yes`),
      'q9 no',
      'q10 no',
    ])
    expect(asked.ok && asked.value.captions).toEqual(['a dry knock on wood'])
  })

  it('read however a line is dressed up', () => {
    const dressed = listen.map((line, index) => `${index + 1}. **${line}**`)

    const asked = read(answer(...dressed, ...never.map((line) => `- ${line}`), wanted))

    expect(asked.ok && asked.value.questions[0]?.ask).toBe('Is it dry 1?')
  })

  it.each([
    ['came twice', 'YES: IS IT DRY 3?'],
    ['asks nothing', 'YES: It is dry.'],
  ])('read without one that %s, while six are left', (_, line) => {
    const asked = read(answer(...listen.slice(2), line, ...never, wanted))

    expect(asked.ok && asked.value.questions.filter(({ wants }) => wants === 'yes')).toHaveLength(6)
  })

  it.each([
    ['too few', [...listen.slice(3), ...never, wanted]],
    ['one too long', [...listen, `NO: ${'Is it'.repeat(80)}?`, 'NO: Is there a voice?', wanted]],
    ['no word of what is wanted', [...listen, ...never]],
    ['nothing of the kind', ['I cannot do that']],
  ])('do not read with %s', (_, lines) => {
    expect(read(answer(...lines)).ok).toBe(false)
  })
})

describe('the ideas of a casting', () => {
  it('are eight apart, each tagged as the sound model is asked', () => {
    const { read } = SoundWriter.ideas(briefOf())
    const eight = texts(8, '').map(
      (_, at) => `${at + 1} | Rope ${at + 1} | "Rope ${at + 1} thrown on planks."`,
    )

    const ideas = read(answer(...eight))

    expect(ideas.ok && ideas.value).toHaveLength(8)
    expect(ideas.ok && ideas.value[0]).toEqual({
      name: 'Rope 1',
      prompt: 'Rope 1 thrown on planks. TrackType: SFX',
    })
  })

  it('read without a line that went wrong or says one twice, while six are left', () => {
    const { read } = SoundWriter.ideas(briefOf())
    const six = texts(6, '').map(
      (_, at) => `${at + 1}. Rope ${at + 1} | Rope ${at + 1} thrown on planks`,
    )

    const ideas = read(answer(...six, '7 | Rope 1 | Rope 1 thrown on stones', '8 | Rope 8'))

    expect(ideas.ok && ideas.value.map((one) => one.name)).toEqual(texts(6, 'Rope'))
    expect(read(answer(...six.slice(1))).ok).toBe(false)
  })

  it('are kept from the names of what was kept or turned down, which say nothing of a sound', () => {
    const told = (since: Parameters<typeof briefOf>[0]) =>
      SoundWriter.ideas(briefOf(since)).messages[1]?.content

    expect(told({ liked: ['Knot on wood'] })).toContain('none of them stands in a prompt')
    expect(told({})).not.toContain('none of them stands in a prompt')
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
    expect(read(answer('1 | Dry knot | A dry knot hits a plank'))).toEqual({
      ok: true,
      value: { name: 'Dry knot', prompt: 'A dry knot hits a plank. TrackType: SFX' },
    })
    expect(read(answer('Dry knot')).ok).toBe(false)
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
      answer('1A | Wet knot | A wet knot hits a plank', '9z | No | Nothing that was asked'),
    )

    expect(one.ok && [...one.value]).toEqual([
      ['1a', { name: 'Wet knot', prompt: 'A wet knot hits a plank. TrackType: SFX' }],
    ])
    expect(read(answer(`1a | Long knot | ${long}`)).ok).toBe(false)
  })

  it('is left out when it is what it was, as the same words make the same take', () => {
    const bare = { ...heard, prompt: 'A knot hits a plank.' }
    const other = { ...bare, id: '1b' }
    const { read: readBoth } = SoundWriter.rewriting(briefOf(), [bare, other])

    const both = readBoth(
      answer('1a | Knot | A knot hits a plank', '1b | Knot | A knot rolls on a plank'),
    )

    expect(both.ok && [...both.value.keys()]).toEqual(['1b'])
    expect(readBoth(answer('1a | Wet knot | a knot, hits a plank.')).ok).toBe(false)
  })
})

/** What the words model answered of an engine that idles, on 30 December 2026 (scripts/casting-words-bench). */
const OF_AN_ENGINE = `SOUND: A low, steady diesel engine hums, starting soft and growing slightly, then fading, in a small, dry, wooden room.

YES: Does it start softly and grow?
YES: Is it a low hum?
YES: Is it a diesel engine?
YES: Does it fade away?
YES: Is it steady?
YES: Is it in a small room?
YES: Is it dry?
YES: Is it wooden?
YES: Does it begin and end?

NO: Is there a voice?
NO: Is there music?`

describe('what the words model really answers', () => {
  it('reads, and its own line of what is wanted is the caption', () => {
    const asked = SoundWriter.questions(briefOf()).read({ response: OF_AN_ENGINE })

    expect(asked.ok && asked.value.questions).toHaveLength(10)
    expect(asked.ok && asked.value.captions).toEqual([
      'A low, steady diesel engine hums, starting soft and growing slightly, then fading, in a small, dry, wooden room.',
    ])
  })

  it('is told of a held sound that it neither begins nor ends', () => {
    const held = readSheet({ moments: [{ ...docks, sound: { seconds: 6, loop: true } }] })
    const words = (sheet: ReturnType<typeof readSheet>) =>
      SoundWriter.ideas(briefOf({}, sheet)).messages[1]?.content ?? ''

    expect(words(held)).toContain('goes on evenly without a beginning or an end')
    expect(words(held)).not.toContain('how it begins and ends')
    expect(words(readSheet())).toContain('how it begins and ends')
  })
})
