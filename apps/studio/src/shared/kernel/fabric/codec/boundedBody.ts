import { parseWholeNumber } from '../patterns/wholeNumber'

/** Anything that streams a body under headers: a `Request` or a `Response`, on any runtime. */
export type StreamedBody = {
  readonly headers: { readonly get: (name: string) => string | null }
  readonly body: ReadableStream<Uint8Array> | null
}

/** A JSON body read under a byte limit, or why it was refused. */
export type BoundedJson =
  | { readonly ok: true; readonly value: unknown }
  | { readonly ok: false; readonly refusal: 'tooLarge' | 'notJson' }

const concatenated = (chunks: readonly Uint8Array[], length: number): Uint8Array<ArrayBuffer> => {
  const bytes = new Uint8Array(length)
  let offset = 0
  for (const chunk of chunks) {
    bytes.set(chunk, offset)
    offset += chunk.byteLength
  }
  return bytes
}

/**
 * A body's bytes, or `null` once it holds more than `maxBytes`
 * (~/Repositories/minigames/docs/specs/008-game-platform/room-message-catalog.md, "Bounded bodies").
 * A declared `Content-Length` over the limit refuses before a byte is read; a body without one, or
 * streaming past it, is counted as it arrives and cancelled once over, so an oversized body never
 * lands whole in a Worker's memory.
 */
export async function boundedBytes(
  message: StreamedBody,
  maxBytes: number,
): Promise<Uint8Array<ArrayBuffer> | null> {
  const declared = parseWholeNumber(message.headers.get('content-length'))
  if (declared !== null && declared > maxBytes) return null
  if (message.body === null) return new Uint8Array()
  const reader = message.body.getReader()
  const chunks: Uint8Array[] = []
  let length = 0
  for (;;) {
    const { done, value } = await reader.read()
    if (done) return concatenated(chunks, length)
    length += value.byteLength
    if (length > maxBytes) {
      await reader.cancel()
      return null
    }
    chunks.push(value)
  }
}

/** A JSON body read through `boundedBytes`: its value, or `tooLarge` or `notJson`. */
export async function boundedJson(message: StreamedBody, maxBytes: number): Promise<BoundedJson> {
  const bytes = await boundedBytes(message, maxBytes)
  if (bytes === null) return { ok: false, refusal: 'tooLarge' }
  try {
    return { ok: true, value: JSON.parse(new TextDecoder().decode(bytes)) as unknown }
  } catch {
    return { ok: false, refusal: 'notJson' }
  }
}
