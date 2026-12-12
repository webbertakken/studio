import { describeDecodeFailure, isPlainObject, type Decoder } from './Decoder'

/** Anything that carries a JSON body: a `Request` or a `Response`, on any runtime. */
export type JsonBodied = { readonly json: () => Promise<unknown> }

/** A JSON body as its decoder reads it, or the reason it cannot. */
export type DecodedBody<T> =
  | { readonly ok: true; readonly value: T }
  | { readonly ok: false; readonly reason: string }

/**
 * Reads a request's or a response's JSON body through `decoder`: the one way a body is read, so
 * what arrives is what its types say (a worker route answers 400 with the reason otherwise).
 */
export async function decodedBody<T>(
  message: JsonBodied,
  decoder: Decoder<T>,
): Promise<DecodedBody<T>> {
  let body: unknown
  try {
    body = await message.json()
  } catch {
    return { ok: false, reason: 'The body is not JSON' }
  }
  const decoded = decoder(body)
  if (decoded.ok) return decoded
  return { ok: false, reason: describeDecodeFailure(decoded.violation) }
}

/**
 * Reads a JSON body through `decoder`, or throws `Error('<what>: <reason>')`: for a client that
 * treats a misshapen answer as the failed call it is.
 */
export async function requireDecodedBody<T>(
  message: JsonBodied,
  decoder: Decoder<T>,
  what: string,
): Promise<T> {
  const decoded = await decodedBody(message, decoder)
  if (!decoded.ok) throw new Error(`${what}: ${decoded.reason}`)
  return decoded.value
}

/**
 * A JSON body as it was sent, or `null` when it is not JSON (an empty body included): for a reader
 * whose decoder refuses `null` as it refuses any other misshapen body.
 */
export async function parsedBody(message: JsonBodied): Promise<unknown> {
  try {
    return await message.json()
  } catch {
    return null
  }
}

/** A JSON body that is an object, as its fields; `null` when it is not JSON or not an object. */
export async function bodyObject(
  message: JsonBodied,
): Promise<Readonly<Record<string, unknown>> | null> {
  const body = await parsedBody(message)
  return isPlainObject(body) ? body : null
}

/**
 * A JSON body's fields, each still to be checked by its reader; a body that is not JSON, or not a
 * JSON object, has none.
 */
export async function bodyFields(message: JsonBodied): Promise<Readonly<Record<string, unknown>>> {
  return (await bodyObject(message)) ?? {}
}
