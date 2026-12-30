// Rules: audition.md, Saying what is wanted: old and new words stand side by side, and what changed is seen.
import { describe, expect, it } from 'vitest'
import { WordChanges } from './wordChanges'

const side = (before: string, after: string, kind: 'gone' | 'new') =>
  WordChanges.between(before, after)
    .filter((piece) => piece.kind === kind)
    .map(({ text }) => text.trim())

describe('what changed between two prompts', () => {
  it('names the words that went and those that came', () => {
    const [old, next] = ['A wet rope thrown on planks.', 'A dry rope thrown on planks, once.']
    expect(side(old, next, 'gone')).toEqual(['wet', 'planks.'])
    expect(side(old, next, 'new')).toEqual(['dry', 'planks, once.'])
  })

  it('is all the same for the same words, and holds the whole new prompt', () => {
    expect(WordChanges.between('A rope.', 'A rope.')).toEqual([{ text: 'A rope.', kind: 'same' }])
    const next = 'Two ropes, one after the other.'
    const kept = WordChanges.between('One rope.', next).filter(({ kind }) => kind !== 'gone')
    expect(kept.map(({ text }) => text).join('')).toBe(next)
  })

  it('has nothing for no words at all', () => {
    expect(WordChanges.between('', '')).toEqual([])
    expect(side('A rope.', '', 'gone')).toEqual(['A rope.'])
  })
})
