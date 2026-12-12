import { describe, expect, it } from 'vitest'
import { fullPromptOf, PICTURE_STYLES, systemPrompt, userPrompt } from './prompts'

const ROOT = {
  root: 'How can a high street live again?',
  trail: [],
  query: 'How can a high street live again?',
}
const DEEPER = {
  root: 'How can a high street live again?',
  trail: ['High street', 'Evening economy'],
  query: 'What would bring people out after six?',
}

describe('userPrompt', () => {
  it('opens a root query with the query alone (brainstorming.md, Words)', () => {
    const prompt = userPrompt({ call: 'directions' }, ROOT)
    expect(prompt.startsWith('Query: How can a high street live again?\n')).toBe(true)
    expect(prompt).not.toContain('Root query:')
    expect(prompt).toContain('{"kind":"broaden"')
  })

  it('gives a deeper query the root and the trail first, so the words stay on subject', () => {
    const prompt = userPrompt({ call: 'directions' }, DEEPER)
    expect(
      prompt.startsWith(
        'Root query: How can a high street live again?\nTrail: High street > Evening economy\nQuery: What would bring people out after six?\n',
      ),
    ).toBe(true)
  })

  it('asks for six pictures per lens, wide different in kind, deep practical', () => {
    expect(userPrompt({ call: 'pictures', lens: 'wide' }, ROOT)).toContain('as different in kind')
    expect(userPrompt({ call: 'pictures', lens: 'deep' }, ROOT)).toContain('practical and specific')
  })

  it('asks for eight angles of two prompts each, unlike the taken ones (brainstorming.md, Gallery view)', () => {
    const prompt = userPrompt({ call: 'angles', taken: ['Night market', 'Pop-up cinema'] }, DEEPER)
    expect(prompt).toContain('Give 8 angles: 8 distinct ways')
    expect(prompt).toContain('2 angles are taken already')
    expect(prompt).toContain(
      '1. Night market\n2. Pop-up cinema\nAnswer with all 8 new angles in one JSON object.',
    )
    expect(prompt).toContain('two picture prompts')
    expect(prompt).toContain('no text, letters')
    expect(prompt).toContain('Write every picture prompt in English.')
    expect(prompt).toContain('{"angles":[{"name":"","prompts":["",""]}]}')
  })

  it('names no taken angles the first time', () => {
    expect(userPrompt({ call: 'angles', taken: [] }, ROOT)).not.toContain('taken already')
  })

  it('names the direction for ideas', () => {
    const prompt = userPrompt(
      { call: 'ideas', direction: 'Night markets: what sells after dark?' },
      DEEPER,
    )
    expect(prompt).toContain(
      'Query: What would bring people out after six?\nDirection: Night markets',
    )
    expect(prompt).toContain('exactly three ideas')
  })

  it('asks for picture prompts in English, never for text (brainstorming.md, Words and Pictures)', () => {
    for (const prompt of [
      userPrompt({ call: 'pictures', lens: 'wide' }, ROOT),
      userPrompt({ call: 'ideas', direction: 'd' }, ROOT),
    ]) {
      expect(prompt).toContain('Write every picture prompt in English.')
      expect(prompt).toContain(
        'no text, letters, numbers, signs, labels, banners, posters, screens, logos or quoted words',
      )
      expect(prompt).toContain('no real people')
      expect(prompt).not.toContain('${')
    }
    expect(userPrompt({ call: 'directions' }, ROOT)).not.toContain('English')
  })
})

describe('systemPrompt', () => {
  it('turns thinking off for the first model only, and asks for the query language', () => {
    expect(systemPrompt(true).endsWith(' /no_think')).toBe(true)
    expect(systemPrompt(false)).not.toContain('/no_think')
    expect(systemPrompt(false)).toContain('Write in the language of the query.')
  })
})

describe('fullPromptOf', () => {
  it('appends the style to the prompt without its final full stop (blueprint A6)', () => {
    expect(fullPromptOf('A night market under strings of bulbs.', 'sketch')).toBe(
      `A night market under strings of bulbs. ${PICTURE_STYLES.sketch}`,
    )
  })

  it.each([
    [
      "A bright blue bus with a sign reading 'Community Hub' parked in a field",
      'A bright blue bus with a sign parked in a field',
    ],
    [
      "A chalkboard with the words 'Available for Events' written in chalk in a hall",
      'A chalkboard written in chalk in a hall',
    ],
    [
      'A van with a banner that says \u201cBuurthuis\u201d near a tree',
      'A van with a banner near a tree',
    ],
    ["A box with a red 'Donate' label on a counter", 'A box with a red label on a counter'],
    ["A turtle's shell beside a fox's den", "A turtle's shell beside a fox's den"],
  ])(
    'drops the quoted words a picture would letter (spec, Pictures: Prompts): %s',
    (prompt, kept) => {
      expect(fullPromptOf(prompt, 'sketch')).toBe(`${kept}. ${PICTURE_STYLES.sketch}`)
    },
  )

  it('never names an absence in a style: distilled models ignore negatives', () => {
    for (const words of Object.values(PICTURE_STYLES))
      expect(words).not.toMatch(/\b(no|without|never|not)\b/i)
  })
})
