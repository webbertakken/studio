// One byte range of an asset (RFC 9110, Range): what a media player asks to seek in a take. Several ranges, other units
// and malformed headers are answered with the whole file, as the RFC allows.

/** A range as R2 reads it: from an offset (for a length, or to the end), or the last bytes. */
export type RequestedRange =
  | { readonly offset: number; readonly length?: number }
  | { readonly suffix: number }

const SINGLE = /^\s*bytes\s*=\s*(\d*)\s*-\s*(\d*)\s*$/

export const ByteRange = {
  /** The one range a `Range` header asks, or null to serve the whole file. */
  parse: (header: string | null): RequestedRange | null => {
    const match = header === null ? null : SINGLE.exec(header)
    if (!match) return null
    const [, first = '', last = ''] = match
    if (first === '') {
      const suffix = Number(last)
      return last !== '' && suffix > 0 ? { suffix } : null
    }
    const offset = Number(first)
    if (last === '') return { offset }
    const end = Number(last)
    return end >= offset ? { offset, length: end - offset + 1 } : null
  },

  /** The first and last byte answered from a file of `size`, or null when the range starts past its end. */
  answered: (range: RequestedRange, size: number): { start: number; end: number } | null => {
    if ('suffix' in range) return { start: Math.max(0, size - range.suffix), end: size - 1 }
    if (range.offset >= size) return null
    const end =
      range.length === undefined ? size - 1 : Math.min(size - 1, range.offset + range.length - 1)
    return { start: range.offset, end }
  },
} as const
