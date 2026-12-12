import { describeDecodeFailure, type Decoder } from './kernel'

/**
 * JSON text (a file, a stored column, a provider's answer) read through `decoder`, or an Error
 * naming `what` and why it does not read: for a reader that treats a misshapen text as the failure
 * it is.
 */
export function requireJson<T>(text: string, decoder: Decoder<T>, what: string): T {
  let value: unknown
  try {
    value = JSON.parse(text)
  } catch (error) {
    throw new Error(`${what} is not JSON`, { cause: error })
  }
  const decoded = decoder(value)
  if (decoded.ok) return decoded.value
  throw new Error(`${what} does not read: ${describeDecodeFailure(decoded.violation)}`)
}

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
