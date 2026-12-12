import { describe, expect, it } from 'vitest'
import { causeCode, errorCode } from './errorCode'

describe('errorCode', () => {
  it('reads the code an error carries', () => {
    expect(errorCode(Object.assign(new Error('gone'), { code: 'ENOENT' }))).toBe('ENOENT')
  })

  it('is undefined for one without', () => {
    expect(errorCode(new Error('plain'))).toBeUndefined()
    expect(errorCode('text')).toBeUndefined()
  })

  it('reads the code of the error that caused it', () => {
    const cause = Object.assign(new Error('socket'), { code: 'ECONNRESET' })
    expect(causeCode(new Error('fetch failed', { cause }))).toBe('ECONNRESET')
    expect(causeCode(new Error('no cause'))).toBeUndefined()
  })
})
