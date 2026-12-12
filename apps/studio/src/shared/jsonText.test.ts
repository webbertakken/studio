import { Codec } from './kernel'
import { describe, expect, it } from 'vitest'
import { jsonOrNull, requireJson } from './jsonText'

const point = Codec.object({ x: Codec.number })

describe('requireJson', () => {
  it('reads JSON text its decoder accepts', () => {
    expect(requireJson('{"x":1}', point, 'the point')).toEqual({ x: 1 })
  })

  it('names what is not JSON', () => {
    expect(() => requireJson('{', point, 'the point')).toThrow('the point is not JSON')
  })

  it('names the field a misshapen value fails on', () => {
    expect(() => requireJson('{"x":"1"}', point, 'the point')).toThrow(
      'the point does not read: x: Expected number, got string',
    )
    expect(() => requireJson('1', point, 'the point')).toThrow(
      'the point does not read: Expected object, got number',
    )
  })
})

describe('jsonOrNull', () => {
  it('reads JSON text its decoder accepts', () => {
    expect(jsonOrNull('{"x":1}', point)).toEqual({ x: 1 })
  })

  it('is null for no text, text that is not JSON, or a value that does not read', () => {
    expect(jsonOrNull(null, point)).toBeNull()
    expect(jsonOrNull(undefined, point)).toBeNull()
    expect(jsonOrNull('{', point)).toBeNull()
    expect(jsonOrNull('{"x":"1"}', point)).toBeNull()
  })
})
