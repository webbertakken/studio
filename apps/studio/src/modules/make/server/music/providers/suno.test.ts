import { objectContaining } from '../../../../../shared/kernel/testing'
import { describe, it, expect, vi, beforeEach } from 'vitest'
import { ProviderApiError } from '../../../../../server/shared/ProviderApiError'
import { submitGeneration, pollStatus } from './suno'

/** What the provider reads of a `fetch` answer; each test fakes only the parts its path reads. */
type FakeResponse = {
  readonly ok: boolean
  readonly status?: number
  readonly json?: () => Promise<unknown>
  readonly text?: () => Promise<string>
  readonly arrayBuffer?: () => Promise<ArrayBuffer>
  readonly headers?: ReadonlyMap<string, string>
}

const mockFetch = vi.fn<(url: string, init: { readonly body: string }) => Promise<FakeResponse>>()
vi.stubGlobal('fetch', mockFetch)

beforeEach(() => {
  vi.clearAllMocks()
})

describe('submitGeneration', () => {
  it('sends correct request to apiframe.ai', async () => {
    mockFetch.mockResolvedValueOnce({
      ok: true,
      json: () => Promise.resolve({ task_id: 'task-123' }),
    })

    const result = await submitGeneration('test-key', {
      prompt: 'epic battle music',
      tags: 'orchestral dramatic',
    })

    expect(result.taskId).toBe('task-123')
    expect(mockFetch).toHaveBeenCalledWith(
      'https://api.apiframe.pro/suno-imagine',
      objectContaining({
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: 'test-key',
        },
      }),
    )

    const sentBody: unknown = JSON.parse(mockFetch.mock.calls[0]![1].body)
    expect(sentBody).toEqual(
      objectContaining({
        prompt: 'epic battle music',
        tags: 'orchestral dramatic',
        model: 'chirp-v4',
      }),
    )
  })

  it('throws ProviderApiError on API error response', async () => {
    mockFetch.mockResolvedValueOnce({
      ok: false,
      status: 400,
      text: () => Promise.resolve('Bad request'),
    })

    await expect(submitGeneration('test-key', { prompt: 'test' })).rejects.toThrow(
      'Suno API error (400): Bad request',
    )
  })

  it('classifies HTTP 5xx submit failures as transient (Sentry Logs)', async () => {
    mockFetch.mockResolvedValueOnce({
      ok: false,
      status: 502,
      text: () => Promise.resolve('Bad Gateway'),
    })

    try {
      await submitGeneration('test-key', { prompt: 'test' })
      expect.fail('expected throw')
    } catch (error) {
      expect(error).toBeInstanceOf(ProviderApiError)
      const apiError = error as ProviderApiError
      expect(apiError.isTransient).toBe(true)
      expect(apiError.kind).toBe('http')
      expect(apiError.httpStatus).toBe(502)
      expect(apiError.provider).toBe('suno')
    }
  })

  it('classifies HTTP 429 submit failures (rate limit) as transient', async () => {
    mockFetch.mockResolvedValueOnce({
      ok: false,
      status: 429,
      text: () => Promise.resolve('Too Many Requests'),
    })

    try {
      await submitGeneration('test-key', { prompt: 'test' })
      expect.fail('expected throw')
    } catch (error) {
      expect(error).toBeInstanceOf(ProviderApiError)
      expect((error as ProviderApiError).isTransient).toBe(true)
    }
  })

  it('classifies HTTP 4xx submit failures as actionable', async () => {
    mockFetch.mockResolvedValueOnce({
      ok: false,
      status: 403,
      text: () => Promise.resolve('Forbidden'),
    })

    try {
      await submitGeneration('test-key', { prompt: 'test' })
      expect.fail('expected throw')
    } catch (error) {
      expect(error).toBeInstanceOf(ProviderApiError)
      expect((error as ProviderApiError).isTransient).toBe(false)
      expect((error as ProviderApiError).httpStatus).toBe(403)
    }
  })

  it('classifies submit network errors as transient', async () => {
    const networkError = new TypeError('Failed to fetch')
    mockFetch.mockRejectedValueOnce(networkError)

    try {
      await submitGeneration('test-key', { prompt: 'test' })
      expect.fail('expected throw')
    } catch (error) {
      expect(error).toBeInstanceOf(ProviderApiError)
      const apiError = error as ProviderApiError
      expect(apiError.isTransient).toBe(true)
      expect(apiError.kind).toBe('network')
      expect(apiError.cause).toBe(networkError)
    }
  })
})

describe('pollStatus', () => {
  it('returns processing status when task is in progress', async () => {
    mockFetch.mockResolvedValueOnce({
      ok: true,
      json: () => Promise.resolve({ status: 'processing', percentage: 50 }),
    })

    const result = await pollStatus('test-key', 'task-123')

    expect(result.status).toBe('processing')
    expect(result.percentage).toBe(50)
  })

  it('returns finished status with songs when complete', async () => {
    const songs = [{ songId: 's1', audioUrl: 'https://example.com/audio.mp3' }]
    mockFetch.mockResolvedValueOnce({
      ok: true,
      json: () => Promise.resolve({ status: 'finished', songs }),
    })

    const result = await pollStatus('test-key', 'task-123')

    expect(result.status).toBe('finished')
    expect(result.songs).toEqual(songs)
  })

  it('returns failed status on error', async () => {
    mockFetch.mockResolvedValueOnce({
      ok: true,
      json: () => Promise.resolve({ status: 'failed', error: 'Quota exceeded' }),
    })

    const result = await pollStatus('test-key', 'task-123')

    expect(result.status).toBe('failed')
    expect(result.error).toBe('Quota exceeded')
  })

  it('classifies HTTP 5xx poll failures as transient (Sentry Logs)', async () => {
    mockFetch.mockResolvedValueOnce({
      ok: false,
      status: 503,
      text: () => Promise.resolve('Service Unavailable'),
    })

    try {
      await pollStatus('test-key', 'task-123')
      expect.fail('expected throw')
    } catch (error) {
      expect(error).toBeInstanceOf(ProviderApiError)
      const apiError = error as ProviderApiError
      expect(apiError.isTransient).toBe(true)
      expect(apiError.kind).toBe('http')
      expect(apiError.httpStatus).toBe(503)
    }
  })

  it('classifies HTTP 4xx poll failures as actionable', async () => {
    mockFetch.mockResolvedValueOnce({
      ok: false,
      status: 404,
      text: () => Promise.resolve('Task not found'),
    })

    try {
      await pollStatus('test-key', 'task-123')
      expect.fail('expected throw')
    } catch (error) {
      expect(error).toBeInstanceOf(ProviderApiError)
      expect((error as ProviderApiError).isTransient).toBe(false)
    }
  })

  it('classifies poll network errors as transient', async () => {
    const networkError = new TypeError('Failed to fetch')
    mockFetch.mockRejectedValueOnce(networkError)

    try {
      await pollStatus('test-key', 'task-123')
      expect.fail('expected throw')
    } catch (error) {
      expect(error).toBeInstanceOf(ProviderApiError)
      const apiError = error as ProviderApiError
      expect(apiError.isTransient).toBe(true)
      expect(apiError.kind).toBe('network')
    }
  })
})
