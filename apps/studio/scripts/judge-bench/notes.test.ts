import { describe, expect, it } from 'vitest'
import type { BenchCase } from './matter'
import { spoiledCases } from './notes'

const spoiled = (id: string, fault: string, strength: 'careful' | 'anybody'): BenchCase => ({
  id,
  task: 'sound',
  suite: 'planted-faults',
  set: 'faults',
  brief: 'a knock',
  takes: [],
  truth: { kind: 'pair', better: 'a', worse: 'b', fault, strength },
  sure: 'made',
})

describe('the takes whose faults the words should name', () => {
  it('are of every fault before a second of any, and plain to anybody', () => {
    const cases = [
      spoiled('hum-1', 'hum', 'anybody'),
      spoiled('hum-2', 'hum', 'anybody'),
      spoiled('faint', 'static', 'careful'),
      spoiled('static-1', 'static', 'anybody'),
    ]
    expect(spoiledCases(cases, 10).map(({ id }) => id)).toEqual(['hum-1', 'static-1', 'hum-2'])
    expect(spoiledCases(cases, 2).map(({ id }) => id)).toEqual(['hum-1', 'static-1'])
  })
})
