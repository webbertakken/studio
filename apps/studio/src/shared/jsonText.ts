import type { Decoder } from './kernel'

/** JSON text read through `decoder`, or null when it is not JSON or does not read. */
export function jsonOrNull<T>(text: string | null | undefined, decoder: Decoder<T>): T | null {
  if (text === null || text === undefined) return null
  let value: unknown
  try {
    value = JSON.parse(text)
  } catch {
    return null
  }
  const decoded = decoder(value)
  return decoded.ok ? decoded.value : null
}
