import { describe, expect, it } from 'vitest'
import {
  CLIENT_LOG_MAX_BATCH,
  CLIENT_LOG_MAX_TEXT,
  parseClientLogBatch,
  sanitiseClientLogEntry,
  scrubText,
} from './clientLogEntry'
import type { LogEntry } from './types'

const entry = (overrides: Partial<LogEntry> = {}): LogEntry => ({
  timestamp: '2026-01-01T00:00:00.000Z',
  level: 'info',
  category: 'generation',
  method: 'POST',
  path: '/jobs/promote',
  status: 200,
  durationMs: 12,
  ...overrides,
})

describe('scrubText', () => {
  it('redacts e-mail addresses and bearer or JWT-like tokens', () => {
    expect(scrubText('failed for ada@example.com')).toBe('failed for [email]')
    expect(scrubText('Authorization: Bearer abc.def-ghi')).toBe('Authorization: Bearer [token]')
    expect(scrubText('token eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiIxIn0.c2lnbmF0dXJl')).toBe(
      'token [token]',
    )
  })

  it('caps the length', () => {
    expect(scrubText('x'.repeat(CLIENT_LOG_MAX_TEXT + 50))).toHaveLength(CLIENT_LOG_MAX_TEXT)
  })
})

describe('sanitiseClientLogEntry', () => {
  it('drops query strings and fragments from the path', () => {
    expect(sanitiseClientLogEntry(entry({ path: '/jobs?game=x&email=a@b.c#top' })).path).toBe(
      '/jobs',
    )
  })

  it('keeps only primitive metadata and drops headers and bodies', () => {
    const sanitised = sanitiseClientLogEntry(
      entry({
        metadata: { game: 'bonaken', promoted: 3, nested: { prompt: 'secret' } },
        requestHeaders: { authorization: 'Bearer x' },
        responseBodyPreview: 'body',
      }),
    )
    expect(sanitised.metadata).toEqual({ game: 'bonaken', promoted: 3 })
    expect(sanitised.requestHeaders).toBeUndefined()
    expect(sanitised.responseBodyPreview).toBeUndefined()
  })

  it('scrubs the error text', () => {
    expect(sanitiseClientLogEntry(entry({ error: 'no role for ada@example.com' })).error).toBe(
      'no role for [email]',
    )
  })
})

describe('parseClientLogBatch', () => {
  it('accepts a batch of well-formed entries, sanitised', () => {
    const result = parseClientLogBatch({ entries: [entry({ path: '/jobs?game=x' })] })
    expect(result).toEqual({ ok: true, entries: [entry({ path: '/jobs' })] })
  })

  it('rejects a missing, empty or oversized batch', () => {
    expect(parseClientLogBatch(null).ok).toBe(false)
    expect(parseClientLogBatch({ entries: [] }).ok).toBe(false)
    const tooMany = Array.from({ length: CLIENT_LOG_MAX_BATCH + 1 }, () => entry())
    expect(parseClientLogBatch({ entries: tooMany }).ok).toBe(false)
  })

  it('rejects an entry with an unknown level or wrong field types', () => {
    expect(parseClientLogBatch({ entries: [{ ...entry(), level: 'fatal' }] }).ok).toBe(false)
    expect(parseClientLogBatch({ entries: [{ ...entry(), status: '200' }] }).ok).toBe(false)
    expect(parseClientLogBatch({ entries: [{ ...entry(), path: 42 }] }).ok).toBe(false)
  })
})
