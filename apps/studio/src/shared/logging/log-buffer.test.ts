import { describe, it, expect } from 'vitest'
import { LogBuffer } from './log-buffer'
import { redactHeaders } from './redact-headers'
import type { LogEntry } from './types'

function createEntry(overrides: Partial<LogEntry> = {}): LogEntry {
  return {
    timestamp: new Date().toISOString(),
    level: 'info',
    category: 'proxy',
    method: 'GET',
    path: '/api/test',
    status: 200,
    durationMs: 42,
    ...overrides,
  }
}

describe('LogBuffer', () => {
  it('pushes and retrieves entries', () => {
    const buffer = new LogBuffer()
    const entry = createEntry()

    buffer.push(entry)

    expect(buffer.getAll()).toEqual([entry])
    expect(buffer.size).toBe(1)
  })

  it('evicts oldest entries when capacity is reached', () => {
    const buffer = new LogBuffer(3)
    const entries = [
      createEntry({ path: '/first' }),
      createEntry({ path: '/second' }),
      createEntry({ path: '/third' }),
      createEntry({ path: '/fourth' }),
    ]

    for (const entry of entries) buffer.push(entry)

    const result = buffer.getAll()
    expect(result).toHaveLength(3)
    expect(result[0]!.path).toBe('/second')
    expect(result[2]!.path).toBe('/fourth')
  })

  it('preserves insertion order (oldest first)', () => {
    const buffer = new LogBuffer()
    const first = createEntry({ path: '/a' })
    const second = createEntry({ path: '/b' })
    const third = createEntry({ path: '/c' })

    buffer.push(first)
    buffer.push(second)
    buffer.push(third)

    const result = buffer.getAll()
    expect(result).toEqual([first, second, third])
  })

  it('clears all entries', () => {
    const buffer = new LogBuffer()
    buffer.push(createEntry())
    buffer.push(createEntry())

    buffer.clear()

    expect(buffer.getAll()).toEqual([])
    expect(buffer.size).toBe(0)
  })

  it('reports size accurately', () => {
    const buffer = new LogBuffer()

    expect(buffer.size).toBe(0)

    buffer.push(createEntry())
    expect(buffer.size).toBe(1)

    buffer.push(createEntry())
    expect(buffer.size).toBe(2)
  })

  it('returns a defensive copy from getAll', () => {
    const buffer = new LogBuffer()
    buffer.push(createEntry())

    const snapshot = buffer.getAll()
    buffer.push(createEntry({ path: '/new' }))

    expect(snapshot).toHaveLength(1)
    expect(buffer.getAll()).toHaveLength(2)
  })
})

describe('redactHeaders', () => {
  it('redacts authorization header', () => {
    const result = redactHeaders({ Authorization: 'Bearer secret-token' })

    expect(result.Authorization).toBe('[REDACTED]')
  })

  it('redacts x-studio-proxy-key header', () => {
    const result = redactHeaders({ 'x-studio-proxy-key': 'my-key' })

    expect(result['x-studio-proxy-key']).toBe('[REDACTED]')
  })

  it('redacts cookie and set-cookie headers', () => {
    const result = redactHeaders({ Cookie: 'session=abc', 'Set-Cookie': 'token=xyz' })

    expect(result.Cookie).toBe('[REDACTED]')
    expect(result['Set-Cookie']).toBe('[REDACTED]')
  })

  it('preserves non-sensitive headers', () => {
    const result = redactHeaders({
      'content-type': 'application/json',
      'x-request-id': '123',
    })

    expect(result['content-type']).toBe('application/json')
    expect(result['x-request-id']).toBe('123')
  })

  it('handles Headers object', () => {
    const headers = new Headers()
    headers.set('authorization', 'Bearer token')
    headers.set('content-type', 'text/plain')

    const result = redactHeaders(headers)

    expect(result.authorization).toBe('[REDACTED]')
    expect(result['content-type']).toBe('text/plain')
  })
})
