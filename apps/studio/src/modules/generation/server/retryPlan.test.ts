// Rules: generation-queue.md, "Trying again".
import { describe, expect, it } from 'vitest'
import { nextTry } from './retryPlan'

const now = Date.parse('2026-12-25T01:42:00.000Z')
const after = (previousAttempts: number, overrides: Partial<Parameters<typeof nextTry>[0]> = {}) =>
  nextTry({
    gameId: 'poker',
    previousAttempts,
    maxAttempts: 3,
    retryable: true,
    now,
    ...overrides,
  })

describe('nextTry', () => {
  it('tries again at once until three attempts in a row failed', () => {
    expect(after(0)).toEqual({ status: 'queued', attempts: 1, retryAt: null })
    expect(after(1)).toEqual({ status: 'queued', attempts: 2, retryAt: null })
    expect(after(3)).toEqual({ status: 'queued', attempts: 4, retryAt: null })
  })

  it('waits ten minutes, an hour, then six hours', () => {
    expect(after(2).retryAt).toBe('2026-12-25T01:52:00.000Z')
    expect(after(5).retryAt).toBe('2026-12-25T02:42:00.000Z')
    expect(after(8).retryAt).toBe('2026-12-25T07:42:00.000Z')
    expect(after(8).status).toBe('queued')
  })

  it('fails for good after the last wait', () => {
    expect(after(11)).toEqual({ status: 'failed', attempts: 12, retryAt: null })
  })

  it('fails at once what no machine could ever do', () => {
    expect(after(0, { retryable: false })).toEqual({ status: 'failed', attempts: 1, retryAt: null })
  })

  it('gives a job up at once when a machine went away with it twice', () => {
    expect(after(0, { losses: 1 })).toMatchObject({ status: 'queued' })
    expect(after(1, { losses: 2 })).toEqual({ status: 'failed', attempts: 2, retryAt: null })
  })

  it.each(['_warmup', '_verification', '_bench'])('never waits for a %s job', (gameId) => {
    expect(after(2, { gameId })).toEqual({ status: 'failed', attempts: 3, retryAt: null })
  })
})
