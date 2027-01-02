import { describe, expect, it } from 'vitest'
import { errorCode } from './errorCode'

describe('errorCode', () => {
  it('reads the code an error carries', () => {
    expect(errorCode(Object.assign(new Error('gone'), { code: 'ENOENT' }))).toBe('ENOENT')
  })

  it('is undefined for one without', () => {
    expect(errorCode(new Error('plain'))).toBeUndefined()
    expect(errorCode('text')).toBeUndefined()
  })
})
