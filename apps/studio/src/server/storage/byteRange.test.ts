// Rules: asset-storage (seeking): a player asks a take by byte ranges; the asset routes answer them.
import { describe, expect, it } from 'vitest'
import { ByteRange } from './byteRange'

describe('a Range header', () => {
  it('reads one range from an offset, to an end or to the file\u2019s end, or a suffix', () => {
    expect(ByteRange.parse('bytes=100-199')).toEqual({ offset: 100, length: 100 })
    expect(ByteRange.parse('bytes=100-')).toEqual({ offset: 100 })
    expect(ByteRange.parse('bytes=-500')).toEqual({ suffix: 500 })
    expect(ByteRange.parse(' bytes = 0-0 ')).toEqual({ offset: 0, length: 1 })
  })

  it('serves the whole file for what it cannot read: none, several ranges, other units, end before start', () => {
    for (const header of [
      null,
      '',
      'bytes=0-1,5-9',
      'items=0-1',
      'bytes=9-1',
      'bytes=-0',
      'bytes=a-b',
    ])
      expect(ByteRange.parse(header)).toBeNull()
  })

  it('names the bytes answered against the file\u2019s size', () => {
    expect(ByteRange.answered({ offset: 100, length: 100 }, 1000)).toEqual({ start: 100, end: 199 })
    expect(ByteRange.answered({ offset: 900, length: 500 }, 1000)).toEqual({ start: 900, end: 999 })
    expect(ByteRange.answered({ offset: 100 }, 1000)).toEqual({ start: 100, end: 999 })
    expect(ByteRange.answered({ suffix: 300 }, 1000)).toEqual({ start: 700, end: 999 })
    expect(ByteRange.answered({ suffix: 3000 }, 1000)).toEqual({ start: 0, end: 999 })
    expect(ByteRange.answered({ offset: 1000 }, 1000)).toBeNull()
  })
})
