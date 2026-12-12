import { describe, it, expect } from 'vitest'
import { isTransientR2Error } from './isTransientR2Error'

describe('isTransientR2Error', () => {
  it('flags the simultaneous-reads rate limit (10058) on get', () => {
    const error = new Error(
      'get: Reduce your rate of simultaneous reads on the same object. (10058)',
    )
    expect(isTransientR2Error(error)).toBe(true)
  })

  it('flags the concurrent-request rate limit (10058) on put', () => {
    const error = new Error('put: Reduce your concurrent request rate for the same object. (10058)')
    expect(isTransientR2Error(error)).toBe(true)
  })

  it('flags the internal error (10001) on get', () => {
    const error = new Error('get: We encountered an internal error. Please try again. (10001)')
    expect(isTransientR2Error(error)).toBe(true)
  })

  it('flags the internal error (10001) on put', () => {
    const error = new Error('put: We encountered an internal error. Please try again. (10001)')
    expect(isTransientR2Error(error)).toBe(true)
  })

  it('walks the Error.cause chain', () => {
    const root = new Error('put: We encountered an internal error. Please try again. (10001)')
    const wrapped = new Error('upload failed', { cause: root })
    expect(isTransientR2Error(wrapped)).toBe(true)
  })

  it('does not flag actionable R2 errors (e.g. object too large)', () => {
    const error = new Error('put: The object exceeded the maximum permitted size. (10011)')
    expect(isTransientR2Error(error)).toBe(false)
  })

  it('does not flag arbitrary application errors', () => {
    expect(isTransientR2Error(new Error('not found'))).toBe(false)
  })

  it('handles non-Error values safely', () => {
    expect(isTransientR2Error('boom')).toBe(false)
    expect(isTransientR2Error(undefined)).toBe(false)
    expect(isTransientR2Error(null)).toBe(false)
  })

  it('terminates on self-referential cause cycles', () => {
    const error = new Error('some failure') as Error & { cause?: unknown }
    error.cause = error
    expect(isTransientR2Error(error)).toBe(false)
  })
})
