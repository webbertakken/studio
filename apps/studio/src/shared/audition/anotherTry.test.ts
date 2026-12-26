import { describe, expect, it } from 'vitest'
import { AnotherTry } from './anotherTry'

describe('another try of the same words', () => {
  it('has three places: two that begin from the sound in hand, and new tries of the words', () => {
    expect(AnotherTry.PLACES.map(({ name, denoise }) => [name, denoise])).toEqual([
      ['Nearly the same', 0.1],
      ['A near relative', 0.2],
      ['New tries of the same words', null],
    ])
  })

  it('puts any place of a slider at the nearest of the three', () => {
    const names = [0, 0.2, 0.3, 0.5, 0.7, 0.8, 1].map((far) => AnotherTry.placeOf(far).name)
    expect(names).toEqual([
      'Nearly the same',
      'Nearly the same',
      'A near relative',
      'A near relative',
      'A near relative',
      'New tries of the same words',
      'New tries of the same words',
    ])
  })

  it('stands its places evenly on the slider, from one end to the other', () => {
    expect(AnotherTry.PLACES.map(({ far }) => far)).toEqual([0, AnotherTry.STEP, 1])
  })
})
