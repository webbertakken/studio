import { describe, expect, it } from 'vitest'
import { REASON_MAX_LENGTH } from './constants'
import { Reason } from './Reason'

describe('Reason.read', () => {
  it('treats absent, null and blank as no reason', () => {
    expect(Reason.read(undefined)).toEqual({ ok: true, reason: null })
    expect(Reason.read(null)).toEqual({ ok: true, reason: null })
    expect(Reason.read('   ')).toEqual({ ok: true, reason: null })
  })

  it('trims text', () => {
    expect(Reason.read('  halo around the vase ')).toEqual({
      ok: true,
      reason: 'halo around the vase',
    })
  })

  it('refuses anything but text', () => {
    expect(Reason.read(42)).toEqual({ ok: false, code: 'reasonInvalid' })
  })

  it('refuses text past the limit, after trimming', () => {
    expect(Reason.read(`${'a'.repeat(REASON_MAX_LENGTH)}  `)).toMatchObject({ ok: true })
    expect(Reason.read('a'.repeat(REASON_MAX_LENGTH + 1))).toEqual({
      ok: false,
      code: 'reasonTooLong',
    })
  })
})

describe('Reason.refusal', () => {
  it('words each code', () => {
    expect(Reason.refusal('reasonRequired').error).toBe('A reason is required')
    expect(Reason.refusal('reasonInvalid').error).toBe('A reason must be text')
    expect(Reason.refusal('reasonTooLong').error).toBe('A reason is at most 500 characters')
  })
})
