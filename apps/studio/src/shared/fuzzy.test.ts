import { describe, expect, it } from 'vitest'
import { findByName } from './fuzzy'

const NAMES = [
  'Backgammon',
  'Belote',
  'Boerenbridge',
  'Capitalism',
  'Checkers',
  'Chess',
  'Dots and Boxes',
  'Find the Differences',
  'Four Groups',
  'Game of Elements',
  'Guess the Picture',
  'Jigsaw Together',
  'Mens erger je niet',
  'Poker TD',
  'Président',
  'Sea Battle',
  'Ten Thousand',
].map((name) => ({ name }))

const find = (typed: string) => findByName(typed, NAMES).map(({ name }) => name)

describe('findByName', () => {
  it.each([
    ['che', 'Chess'],
    ['ftd', 'Find the Differences'],
    ['goe', 'Game of Elements'],
    ['mejn', 'Mens erger je niet'],
    ['jigsaw', 'Jigsaw Together'],
    ['diff', 'Find the Differences'],
    ['battle sea', 'Sea Battle'],
    ['bckgmn', 'Backgammon'],
    ['president', 'Président'],
    ['  POKER ', 'Poker TD'],
  ])('finds by %j first %s', (typed, name) => {
    expect(find(typed)[0]).toBe(name)
  })

  it.each([
    ['backgemmon', 'Backgammon'],
    ['cehss', 'Chess'],
    ['jigsaww', 'Jigsaw Together'],
  ])('forgives the slip in %j', (typed, name) => {
    expect(find(typed)).toEqual([name])
  })

  it('leaves out names that only hold the letters somewhere', () => {
    expect(find('zzz')).toEqual([])
    expect(find('chess')).toEqual(['Chess'])
    expect(find('tone')).not.toContain('Find the Differences')
  })

  it('keeps every name in its order while nothing is typed', () => {
    expect(find(' ')).toEqual(NAMES.map(({ name }) => name))
  })

  it('tells which letters were meant', () => {
    expect([...(findByName('ftd', NAMES)[0]?.at ?? [])]).toEqual([0, 5, 9])
  })
})
