import { objectContaining } from '../../../../../shared/kernel/testing'
import { describe, it, expect, vi, beforeEach } from 'vitest'
import { ProviderApiError } from '../../../../../server/shared/ProviderApiError'
import { generateSoundEffect } from './elevenlabs'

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

describe('generateSoundEffect', () => {
  it('sends correct request to ElevenLabs API', async () => {
    const fakeAudioBuffer = new ArrayBuffer(1024)
    mockFetch.mockResolvedValueOnce({
      ok: true,
      arrayBuffer: () => Promise.resolve(fakeAudioBuffer),
      headers: new Map([['content-type', 'audio/mpeg']]),
    })

    const result = await generateSoundEffect('test-api-key', {
      prompt: 'sword clash',
      durationSeconds: 2,
    })

    expect(result.audioBuffer).toBe(fakeAudioBuffer)
    expect(mockFetch).toHaveBeenCalledWith(
      'https://api.elevenlabs.io/v1/sound-generation?output_format=mp3_44100_128',
      objectContaining({
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'xi-api-key': 'test-api-key',
        },
      }),
    )

    const sentBody: unknown = JSON.parse(mockFetch.mock.calls[0]![1].body)
    expect(sentBody).toEqual(objectContaining({ text: 'sword clash', duration_seconds: 2 }))
  })

  it('throws ProviderApiError on API error response', async () => {
    mockFetch.mockResolvedValueOnce({
      ok: false,
      status: 422,
      text: () => Promise.resolve('Validation error'),
    })

    await expect(generateSoundEffect('test-api-key', { prompt: '' })).rejects.toThrow(
      'ElevenLabs API error (422): Validation error',
    )
  })

  it('classifies HTTP 5xx as transient (Sentry Logs, not Issue)', async () => {
    mockFetch.mockResolvedValueOnce({
      ok: false,
      status: 503,
      text: () => Promise.resolve('Service Unavailable'),
    })

    try {
      await generateSoundEffect('test-api-key', { prompt: 'thud' })
      expect.fail('expected throw')
    } catch (error) {
      expect(error).toBeInstanceOf(ProviderApiError)
      const apiError = error as ProviderApiError
      expect(apiError.isTransient).toBe(true)
      expect(apiError.kind).toBe('http')
      expect(apiError.httpStatus).toBe(503)
      expect(apiError.provider).toBe('elevenlabs')
    }
  })

  it('classifies HTTP 429 (rate limit) as transient', async () => {
    mockFetch.mockResolvedValueOnce({
      ok: false,
      status: 429,
      text: () => Promise.resolve('Too Many Requests'),
    })

    try {
      await generateSoundEffect('test-api-key', { prompt: 'thud' })
      expect.fail('expected throw')
    } catch (error) {
      expect(error).toBeInstanceOf(ProviderApiError)
      expect((error as ProviderApiError).isTransient).toBe(true)
    }
  })

  it('classifies HTTP 4xx auth/validation errors as actionable', async () => {
    mockFetch.mockResolvedValueOnce({
      ok: false,
      status: 401,
      text: () => Promise.resolve('Invalid API key'),
    })

    try {
      await generateSoundEffect('test-api-key', { prompt: 'thud' })
      expect.fail('expected throw')
    } catch (error) {
      expect(error).toBeInstanceOf(ProviderApiError)
      expect((error as ProviderApiError).isTransient).toBe(false)
      expect((error as ProviderApiError).httpStatus).toBe(401)
    }
  })

  it('classifies network errors (fetch rejection) as transient', async () => {
    const networkError = new TypeError('Failed to fetch')
    mockFetch.mockRejectedValueOnce(networkError)

    try {
      await generateSoundEffect('test-api-key', { prompt: 'thud' })
      expect.fail('expected throw')
    } catch (error) {
      expect(error).toBeInstanceOf(ProviderApiError)
      const apiError = error as ProviderApiError
      expect(apiError.isTransient).toBe(true)
      expect(apiError.kind).toBe('network')
      expect(apiError.cause).toBe(networkError)
      expect(apiError.message).toContain('Failed to fetch')
    }
  })

  it('omits optional parameters when not provided', async () => {
    const fakeAudioBuffer = new ArrayBuffer(512)
    mockFetch.mockResolvedValueOnce({
      ok: true,
      arrayBuffer: () => Promise.resolve(fakeAudioBuffer),
      headers: new Map([['content-type', 'audio/mpeg']]),
    })

    await generateSoundEffect('test-key', { prompt: 'explosion' })

    const sentBody: unknown = JSON.parse(mockFetch.mock.calls[0]![1].body)
    expect(sentBody).toEqual({ text: 'explosion' })
  })
})
