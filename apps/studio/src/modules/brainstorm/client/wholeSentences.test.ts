import { describe, expect, it } from 'vitest'
import { fittedText, sentencesOf } from './wholeSentences'

/** brainstorming.md, Ideas and pictures: an idea's text is never cut mid-sentence. */

describe('sentencesOf', () => {
  it('splits a text after each full stop, question or exclamation mark', () => {
    expect(sentencesOf(' Lend empty shops. Makers try it! Why not?  ')).toEqual([
      'Lend empty shops.',
      'Makers try it!',
      'Why not?',
    ])
  })

  it('keeps a text without an ending as one sentence, and an empty text as none', () => {
    expect(sentencesOf('No full stop')).toEqual(['No full stop'])
    expect(sentencesOf('  ')).toEqual([])
  })

  it('does not split inside a number', () => {
    expect(sentencesOf('It costs 2.50 a week. Cheap.')).toEqual(['It costs 2.50 a week.', 'Cheap.'])
  })
})

describe('fittedText', () => {
  const sentences = ['One two.', 'Three four.', 'Five six.']
  const upTo = (length: number) => (text: string) => text.length <= length

  it('keeps every sentence when they all fit', () => {
    expect(fittedText(sentences, upTo(100))).toBe('One two. Three four. Five six.')
  })

  it('drops whole sentences from the end until the rest fits', () => {
    expect(fittedText(sentences, upTo(25))).toBe('One two. Three four.')
  })

  it('never drops the first sentence, even when it does not fit', () => {
    expect(fittedText(sentences, upTo(3))).toBe('One two.')
  })

  it('answers nothing for no sentences', () => {
    expect(fittedText([], upTo(10))).toBe('')
  })
})
