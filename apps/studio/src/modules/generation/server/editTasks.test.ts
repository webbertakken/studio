// Rules: models-and-profiles.md (a mask-free remover is told the object by name).
import { describe, expect, it } from 'vitest'
import { composeRemovalInstruction } from './editTasks'

describe('composeRemovalInstruction', () => {
  it.each(['the red bicycle', 'red bicycle', 'a red bicycle', 'An  red   bicycle'])(
    'names the object once, whatever its article: %s',
    (object) => {
      expect(composeRemovalInstruction(object)).toBe(
        'Remove the red bicycle and its shadow and reflection. Keep everything else in the image exactly the same.',
      )
    },
  )

  it('keeps a word that only starts like an article', () => {
    expect(composeRemovalInstruction('theatre poster')).toMatch(/^Remove the theatre poster and/)
  })

  it('refuses an object with no name', () => {
    expect(() => composeRemovalInstruction('  ')).toThrow(/Name the object to remove/)
  })
})
