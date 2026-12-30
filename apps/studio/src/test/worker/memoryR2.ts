/**
 * An R2 bucket in the memory of the test, with as much of R2 as the studio asks of it; what it does not know it refuses,
 * so that no test passes by an option that did nothing. Tests only.
 */
import { createHash } from 'node:crypto'

type Kept = {
  readonly bytes: Uint8Array<ArrayBuffer>
  readonly httpMetadata: R2HTTPMetadata
  readonly customMetadata: Record<string, string>
  readonly etag: string
  readonly uploaded: Date
}

const PAGE = 1_000

const refuseUnknown = (options: object | undefined, known: readonly string[]): void => {
  for (const name of Object.keys(options ?? {}))
    if (!known.includes(name)) throw new Error(`the bucket of a test does not know "${name}"`)
}

const bytesOf = async (value: unknown): Promise<Uint8Array<ArrayBuffer>> =>
  new Uint8Array(await new Response(value as BodyInit).arrayBuffer())

export const memoryR2 = (): R2Bucket => {
  const kept = new Map<string, Kept>()

  const head = (key: string, { bytes, httpMetadata, customMetadata, etag, uploaded }: Kept) => ({
    key,
    size: bytes.length,
    httpMetadata,
    customMetadata,
    etag,
    httpEtag: `"${etag}"`,
    uploaded,
  })

  const cut = (bytes: Uint8Array<ArrayBuffer>, range?: { offset?: number; length?: number }) => {
    refuseUnknown(range, ['offset', 'length'])
    const offset = range?.offset ?? 0
    return bytes.slice(offset, range?.length === undefined ? undefined : offset + range.length)
  }

  return {
    put: async (key: string, value: unknown, options?: R2PutOptions) => {
      refuseUnknown(options, ['httpMetadata', 'customMetadata'])
      const bytes = await bytesOf(value)
      const { httpMetadata = {}, customMetadata = {} } = options ?? {}
      const one: Kept = {
        bytes,
        httpMetadata: httpMetadata as R2HTTPMetadata,
        customMetadata,
        etag: createHash('md5').update(bytes).digest('hex'),
        uploaded: new Date(),
      }
      kept.set(key, one)
      return head(key, one)
    },
    get: async (key: string, options?: { range?: { offset?: number; length?: number } }) => {
      refuseUnknown(options, ['range'])
      const one = kept.get(key)
      if (one === undefined) return null
      const body = new Response(cut(one.bytes, options?.range))
      return {
        ...head(key, one),
        body: body.body,
        arrayBuffer: () => body.arrayBuffer(),
        text: () => body.text(),
        json: () => body.json(),
      }
    },
    head: async (key: string) => {
      const one = kept.get(key)
      return one === undefined ? null : head(key, one)
    },
    delete: async (keys: string | readonly string[]) => {
      for (const key of typeof keys === 'string' ? [keys] : keys) kept.delete(key)
    },
    list: async (options?: R2ListOptions) => {
      refuseUnknown(options, ['prefix', 'cursor', 'limit'])
      const { prefix = '', cursor = '', limit = PAGE } = options ?? {}
      const all = [...kept].filter(([key]) => key.startsWith(prefix) && key > cursor)
      const page = all.toSorted(([one], [other]) => (one < other ? -1 : 1)).slice(0, limit)
      const objects = page.map(([key, one]) => head(key, one))
      const last = page.at(-1)?.[0]
      return all.length > page.length && last !== undefined
        ? { objects, truncated: true, cursor: last, delimitedPrefixes: [] }
        : { objects, truncated: false, delimitedPrefixes: [] }
    },
  } as unknown as R2Bucket
}
