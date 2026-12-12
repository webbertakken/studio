import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { retryTransientR2Op } from './retryTransientR2Op'

const transient = () =>
  new Error('get: Reduce your rate of simultaneous reads on the same object. (10058)')
const internal = () => new Error('put: We encountered an internal error. Please try again. (10001)')

describe('retryTransientR2Op', () => {
  beforeEach(() => {
    vi.spyOn(console, 'warn').mockImplementation(() => {})
  })

  afterEach(() => {
    vi.restoreAllMocks()
  })

  it('returns the result without retrying when the operation succeeds', async () => {
    const operation = vi.fn(async () => 'ok')

    const result = await retryTransientR2Op(operation, { sleep: async () => {}, random: () => 0 })

    expect(result).toBe('ok')
    expect(operation).toHaveBeenCalledTimes(1)
  })

  it('retries a transient 10058 error and eventually succeeds', async () => {
    const operation = vi
      .fn<() => Promise<string>>()
      .mockRejectedValueOnce(transient())
      .mockRejectedValueOnce(transient())
      .mockResolvedValueOnce('recovered')

    const result = await retryTransientR2Op(operation, { sleep: async () => {}, random: () => 0.5 })

    expect(result).toBe('recovered')
    expect(operation).toHaveBeenCalledTimes(3)
  })

  it('retries a transient 10001 internal error', async () => {
    const operation = vi
      .fn<() => Promise<string>>()
      .mockRejectedValueOnce(internal())
      .mockResolvedValueOnce('recovered')

    const result = await retryTransientR2Op(operation, { sleep: async () => {}, random: () => 0 })

    expect(result).toBe('recovered')
    expect(operation).toHaveBeenCalledTimes(2)
  })

  it('rethrows once attempts are exhausted', async () => {
    const operation = vi.fn(async () => {
      throw transient()
    })

    await expect(
      retryTransientR2Op(operation, { maxAttempts: 3, sleep: async () => {}, random: () => 0 }),
    ).rejects.toThrow('(10058)')
    expect(operation).toHaveBeenCalledTimes(3)
  })

  it('does not retry non-transient errors', async () => {
    const operation = vi.fn(async () => {
      throw new Error('put: The object exceeded the maximum permitted size. (10011)')
    })

    await expect(
      retryTransientR2Op(operation, { sleep: async () => {}, random: () => 0 }),
    ).rejects.toThrow('(10011)')
    expect(operation).toHaveBeenCalledTimes(1)
  })

  it('applies exponential backoff with full jitter via the injected sources', async () => {
    const delays: number[] = []
    const sleep = vi.fn(async (ms: number) => {
      delays.push(ms)
    })
    const operation = vi
      .fn<() => Promise<string>>()
      .mockRejectedValueOnce(transient())
      .mockRejectedValueOnce(transient())
      .mockRejectedValueOnce(transient())
      .mockResolvedValueOnce('ok')

    await retryTransientR2Op(operation, {
      baseDelayMs: 100,
      maxDelayMs: 10_000,
      sleep,
      random: () => 1,
    })

    // cappedDelay = base * 2^attempt, jitter multiplier pinned to 1.
    expect(delays).toEqual([100, 200, 400])
  })

  it('caps the backoff at maxDelayMs', async () => {
    const delays: number[] = []
    const sleep = vi.fn(async (ms: number) => {
      delays.push(ms)
    })
    const operation = vi
      .fn<() => Promise<string>>()
      .mockRejectedValueOnce(transient())
      .mockRejectedValueOnce(transient())
      .mockResolvedValueOnce('ok')

    await retryTransientR2Op(operation, {
      baseDelayMs: 1000,
      maxDelayMs: 1500,
      sleep,
      random: () => 1,
    })

    expect(delays).toEqual([1000, 1500])
  })

  it('logs a warn breadcrumb per retry, not an error', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    const error = vi.spyOn(console, 'error').mockImplementation(() => {})
    const operation = vi
      .fn<() => Promise<string>>()
      .mockRejectedValueOnce(transient())
      .mockResolvedValueOnce('ok')

    await retryTransientR2Op(operation, {
      label: 'get golem',
      sleep: async () => {},
      random: () => 0,
    })

    expect(warn).toHaveBeenCalledTimes(1)
    expect(warn.mock.calls[0]![0]).toContain('get golem')
    expect(error).not.toHaveBeenCalled()
  })
})
