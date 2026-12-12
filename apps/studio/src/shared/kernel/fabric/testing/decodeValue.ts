import { describeDecodeFailure, type Decoder } from '../codec/Decoder'

/**
 * Read a value in a test through a decoder. A value that does not decode throws, naming the bad
 * field.
 */
export function decodeValue<T>(decoder: Decoder<T>, value: unknown): T {
  const decoded = decoder(value)
  if (decoded.ok) return decoded.value
  throw new TypeError(`The value does not decode: ${describeDecodeFailure(decoded.violation)}`)
}
