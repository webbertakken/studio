// Rules: audition.md, Sounds: a sound's name stays short however far it is refined.
import { describe, expect, it } from 'vitest'
import { SoundNames } from './soundNames'

describe('the tries of the same words', () => {
  it('count on from the highest there is, whichever of them they are made from', () => {
    const names = ['Rope', 'Rope, try 9', 'Rope, try 10', 'Oar, try 40']
    expect(SoundNames.lastTry('Rope', names)).toBe(10)
    expect(SoundNames.lastTry('Rope, try 3', names)).toBe(10)
    expect(SoundNames.lastTry('Gull', names)).toBe(0)
    expect(SoundNames.nthTry('Rope, try 3', 11)).toBe('Rope, try 11')
  })

  it('fit the longest name a take may have, and still know one another', () => {
    const long = 'A wet rope that is thrown on the old planks of the quay by hand!'
    expect(long).toHaveLength(64)
    const made = SoundNames.nthTry(long, 12)
    expect(made.length).toBeLessThanOrEqual(64)
    expect(SoundNames.lastTry(long, [long, made])).toBe(12)
  })
})

describe('the short name of a sound beside its source', () => {
  it.each([
    ['bend', 'Rope, try 3, bit higher', 'Rope, try 3', 'Bit higher'],
    ['again', 'Rope, try 12', 'Rope, try 12', 'Try 12'],
    ['words', 'Oar on a rail', 'Oar on a rail', 'Oar on a rail'],
  ] as const)('of a row made by %s', (way, name, take, short) => {
    expect(SoundNames.short(way, name, take)).toBe(short)
  })
})
