import { type Decoder, isPlainObject, isUnknownArray, Json } from './kernel'

/**
 * JSON text the studio stored itself (a D1 column, a KV value). A column written before a shape
 * existed can hold anything, so every read is checked, never cast.
 */

/** The stored value; unparseable or absent text reads as null. */
export const parseStored = (json: string | null): unknown => {
  if (json === null || json === '') return null
  const parsed = Json.parse(json)
  return parsed.ok ? parsed.value : null
}

/** A stored array; anything else reads as an empty one. */
export const storedArray = (json: string | null): readonly unknown[] => {
  const value = parseStored(json)
  return isUnknownArray(value) ? value : []
}

/** The text entries of a stored list of strings. */
export const storedStrings = (json: string | null): string[] =>
  storedArray(json).filter((entry): entry is string => typeof entry === 'string')

/** A stored map; anything else reads as an empty one. */
export const storedRecord = (json: string | null): Record<string, unknown> => {
  const value = parseStored(json)
  return isPlainObject(value) ? value : {}
}

/** Each stored entry its decoder reads, and how many it could not (for the caller to log). */
export const storedList = <T>(
  json: string | null,
  decoder: Decoder<T>,
): { readonly values: T[]; readonly dropped: number } => {
  const entries = storedArray(json)
  const values = entries.flatMap((entry) => {
    const decoded = decoder(entry)
    return decoded.ok ? [decoded.value] : []
  })
  return { values, dropped: entries.length - values.length }
}
