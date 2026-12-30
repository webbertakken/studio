import { describe, expect, it } from 'vitest'
import type { BenchCase, BenchTruth } from '../../../../shared/listening/judgeBenchmark'
import { harbourBenchmark } from '../../../../shared/listening/judgeBenchmark.fixture'
import { ordinal, outcomeOf, placesOf, titlesOf, truthOf } from './caseWords'
import {
  cautionWords,
  markWords,
  memoryWords,
  nameInSentence,
  shortName,
  testWords,
  timeWords,
} from './words'

const whole = harbourBenchmark({ files: [`${'a'.repeat(64)}.flac`] })
const [ear, gull] = whole.judges
const [example] = whole.cases
if (!ear || !gull || !example) throw new Error('no fixture')

describe('the words of a judge', () => {
  it('leave its size and its parts out of its name', () => {
    const named = (label: string) => ({ ...ear, label })

    expect(shortName(named('Counting judge (CLAP2)'))).toBe('Counting judge')
    expect(shortName(named('Gull 7B Instruct'))).toBe('Gull')
    expect(nameInSentence(named('Counting judge (CLAP2)'))).toBe('the counting judge')
    expect(nameInSentence(named('Harbour Ear'))).toBe('Harbour Ear')
  })

  it('say which of the two memories was measured, and what was not measured', () => {
    expect(memoryWords(ear)).toBe('4 GB free on the card')
    expect(memoryWords(gull)).toMatch(/^8 GB for its own work/)
    expect(memoryWords({ ...ear, memoryGib: null })).toBe('Not measured')
    expect(timeWords(ear, 'sound')).toBe('24 sounds in 3 s, and 13 s to start')
    expect(timeWords(ear, 'music')).toBe('20 songs in 26 s, and 13 s to start')
    expect(timeWords(gull, 'music')).toBe('Not measured')
    expect(
      timeWords({ ...gull, timings: [{ task: 'sound', takes: 24, seconds: 300 }] }, 'sound'),
    ).toBe('24 sounds in 5 min')
  })
})

describe('the words of a number', () => {
  const mark = { low: 6, high: 9, sure: 'sure' as const, heard: 40, of: 40 }

  it('are so many of ten, or how alike the marks are', () => {
    expect(markWords(mark, 'ten')).toBe('6 to 9 of 10')
    expect(markWords({ ...mark, high: 6 }, 'ten')).toBe('6 of 10')
    expect(markWords({ ...mark, low: 3, high: 6 }, 'alike')).toBe('not alike')
    expect(markWords({ ...mark, low: 5, high: 6 }, 'alike')).toBe('hardly alike')
    expect(markWords({ ...mark, low: 10, high: 10 }, 'alike')).toBe('nearly the same')
  })

  it('warn of luck, of a part and of few cases, and of nothing else', () => {
    expect(cautionWords(mark)).toBe('')
    expect(cautionWords({ ...mark, heard: 6, of: 6 })).toBe('6 cases')
    expect(cautionWords({ ...mark, sure: 'luck', heard: 6 })).toBe('may be luck, heard 6 of 40')
  })

  it('name a test that nobody foresaw by itself', () => {
    expect(testWords('night-ferries', 'sound').name).toBe('night ferries')
  })
})

describe('the words of a case', () => {
  const caseOf = (
    truth: BenchTruth,
    scores: readonly number[],
    right: number | null,
  ): BenchCase => ({
    ...example,
    truth,
    takes: scores.map((_, at) => ({
      take: 'abcdef'.charAt(at),
      file: '',
      seconds: 1,
      brief: 'brief-0',
    })),
    said: [{ by: 'gull', scores: [...scores], answers: [], right }],
  })
  const wordsOf = (...given: Parameters<typeof caseOf>) => outcomeOf(caseOf(...given), 'gull')

  it('say what a judge made of it', () => {
    expect(wordsOf({ kind: 'order', groups: [['b'], ['a', 'c']] }, [3, 2, 1], 0.5)).toEqual({
      isRight: false,
      words: 'The owner’s came 2nd of 3',
    })
    expect(
      wordsOf({ kind: 'labels', labels: { a: 1, b: 0, c: 1, d: 0 } }, [4, 1, 3, 2], 1),
    ).toEqual({ isRight: true, words: '2 of its 2 in front' })
    expect(wordsOf({ kind: 'pair', better: 'a', worse: 'b' }, [1, 2], 0)?.words).toBe('Wrong')
    expect(wordsOf({ kind: 'ratings', ratings: {} }, [1, 2], 0.8)?.words).toBe('Much as they said')
    expect(wordsOf({ kind: 'ratings', ratings: {} }, [1, 2], 0)?.words).toBe(
      'Unlike what they said',
    )
    expect(wordsOf({ kind: 'ratings', ratings: {} }, [1, 2], -0.8)?.words).toBe(
      'The other way round',
    )
  })

  it('say nothing for a judge that did not hear it, or where nobody knows', () => {
    const pair: BenchTruth = { kind: 'pair', better: 'a', worse: 'b' }

    expect(outcomeOf(caseOf(pair, [1, 2], 1), 'foghorn')).toBeNull()
    expect(wordsOf(pair, [1, 2], null)).toBeNull()
    expect(wordsOf({ kind: 'held-out' }, [1, 2], 1)).toBeNull()
    expect(truthOf({ kind: 'held-out' }, 'a', 'webber')).toBeNull()
    expect(truthOf({ kind: 'ratings', ratings: {} }, 'a', 'people-sound')).toBeNull()
  })

  it('say what is true of each take', () => {
    const pair: BenchTruth = { kind: 'pair', better: 'a', worse: 'b', fault: 'tail cut' }

    expect(truthOf(pair, 'b', 'planted-faults')?.words).toBe('Spoiled: tail cut')
    expect(truthOf(pair, 'a', 'people-votes')?.words).toBe('Chosen')
    expect(truthOf({ kind: 'ratings', ratings: { a: { fit: 4.25 } } }, 'a', '')?.words).toBe(
      '4.3 of 5',
    )
  })

  it('give takes that score alike one place', () => {
    expect(placesOf([2, 3, 2, 1])).toEqual([2, 1, 2, 4])
    expect([1, 2, 3, 4, 11, 22].map(ordinal)).toEqual(['1st', '2nd', '3rd', '4th', '11th', '22nd'])
  })

  it('leave out of its title what every brief of the game shares', () => {
    const titles = titlesOf(whole.briefs)

    expect(titles.get('brief-0')).toBe(
      'A boat docks. What a player should hear: a soft knock of wood, then the rope lands.',
    )
    expect(titlesOf({ one: { brief: 'The moment: rain.', questions: [] } }).get('one')).toBe(
      'Rain.',
    )
  })
})
