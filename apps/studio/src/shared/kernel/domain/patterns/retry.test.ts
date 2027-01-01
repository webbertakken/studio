import { describe, expect, it } from 'vitest'
import { Backoff } from './retry'

const waits = (jitter: Backoff['jitter'], drawn: number): readonly number[] =>
  [0, 1, 2, 3].map((retry) =>
    Backoff.delayMs({ baseMs: 100, maxMs: 500, jitter }, retry, () => drawn),
  )

describe('Backoff.delayMs', () => {
  it('doubles up to the longest wait without a jitter', () => {
    expect(waits('none', 0.5)).toEqual([100, 200, 400, 500])
  })

  it('draws a full jitter from zero up', () => {
    expect(waits('full', 0)).toEqual([0, 0, 0, 0])
    expect(waits('full', 0.5)).toEqual([50, 100, 200, 250])
  })

  it('draws a half jitter from half the wait up', () => {
    expect(waits('half', 0)).toEqual([50, 100, 200, 250])
    expect(waits('half', 0.5)).toEqual([75, 150, 300, 375])
  })
})
