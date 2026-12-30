// Rules: audio-judges.md, "A set that differs".
import { describe, expect, it } from 'vitest'
import { printOf } from '../types/hearing.fixture'
import { type Contender, Differing } from './differing'
import { drawn } from './drawn.fixture'
import { Prints } from './prints'

const TOO_ALIKE = 0.9

/** A print that points mostly one way: takes of one `way` sound alike. */
const pointing = (way: number, turned = 0): string =>
  printOf((at) => (at % 8 === way ? 100 : 0) + (at % 8 === (way + 1) % 8 ? turned : 0))

const take = (id: string, score: number, way: number, idea = id): Contender => ({
  id,
  idea,
  score,
  print: pointing(way),
})

const choose = (contenders: readonly Contender[], most: number, held: readonly Contender[] = []) =>
  Differing.choose(contenders, { most, tooAlike: TOO_ALIKE, held })

describe('a set that differs', () => {
  it('begins with the best, and passes over what sounds like one that is in', () => {
    const { chosen, left } = choose(
      [take('b', 0.9, 0), take('a', 0.95, 0), take('c', 0.6, 3), take('d', 0.5, 5)],
      3,
    )

    expect(chosen).toEqual(['a', 'c', 'd'])
    expect(left).toEqual(new Map([['b', 'too alike']]))
  })

  it('holds two of one idea at most', () => {
    const { chosen, left } = choose(
      [0, 1, 2, 3].map((way) => take(`t${way}`, 0.9 - way / 100, way, way < 3 ? 'one' : 'other')),
      4,
    )

    expect(chosen).toEqual(['t0', 't1', 't3'])
    expect(left.get('t2')).toBe('of an idea that is in twice')
  })

  it('keeps what a person put in, whatever its score, and chooses the others beside it', () => {
    const held = take('mine', 0.1, 2)
    const { chosen } = choose([take('like-mine', 1, 2), take('a', 0.8, 4), held], 2, [held])

    expect(chosen).toEqual(['mine', 'a'])
  })

  it('says of everybody else that others were better', () => {
    expect(choose([take('a', 0.9, 0), take('b', 0.4, 4)], 1).left).toEqual(
      new Map([['b', 'others were better']]),
    )
  })

  it('never holds two that are too alike, nor three of an idea, and tells of each take once', () => {
    for (let seed = 0; seed < 40; seed++) {
      const draw = drawn(seed)
      const contenders = Array.from({ length: 48 }, (_, index) => ({
        id: `t${index}`,
        idea: `i${Math.floor(draw() * 8)}`,
        score: draw(),
        print: pointing(Math.floor(draw() * 8), Math.floor(draw() * 120)),
      }))
      const { chosen, left } = choose(contenders, 10)
      const taken = contenders.filter(({ id }) => chosen.includes(id))

      expect(chosen.length).toBeLessThanOrEqual(10)
      expect([...chosen, ...left.keys()].toSorted()).toEqual(
        contenders.map(({ id }) => id).toSorted(),
      )
      for (const idea of new Set(taken.map((one) => one.idea)))
        expect(taken.filter((one) => one.idea === idea).length).toBeLessThanOrEqual(2)
      for (const one of taken)
        for (const other of taken)
          if (one.id !== other.id)
            expect(Prints.likeness(Prints.read(one.print), Prints.read(other.print))).toBeLessThan(
              TOO_ALIKE,
            )
    }
  })
})
