import { describe, expect, it } from 'vitest'
import { Codec } from './kernel'
import { parseStored, storedArray, storedList, storedRecord, storedStrings } from './storedJson'

describe('storedJson', () => {
  it('reads unparseable or absent text as nothing', () => {
    expect([parseStored('{oops'), parseStored(null), parseStored('')]).toEqual([null, null, null])
  })

  it('reads an array, and anything else as an empty one', () => {
    expect([storedArray('[1,"a"]'), storedArray('{"a":1}'), storedArray('{oops')]).toEqual([
      [1, 'a'],
      [],
      [],
    ])
  })

  it('keeps only the text entries of a stored list of strings', () => {
    expect(storedStrings('["a",2,"b",null]')).toEqual(['a', 'b'])
  })

  it('reads a map, and anything else as an empty one', () => {
    expect([storedRecord('{"a":1}'), storedRecord('[1]'), storedRecord('null')]).toEqual([
      { a: 1 },
      {},
      {},
    ])
  })

  it('decodes each entry of a stored list and counts those it cannot read', () => {
    const decoder = Codec.object({ id: Codec.string })

    expect(storedList('[{"id":"a"},{"id":2},{"id":"b"}]', decoder)).toEqual({
      values: [{ id: 'a' }, { id: 'b' }],
      dropped: 1,
    })
  })
})
