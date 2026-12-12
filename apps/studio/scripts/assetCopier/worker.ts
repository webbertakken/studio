// The copier (scripts/copy-assets-from-minis.ts): one page of a source prefix per call, copied into studio-assets
// unless it is already there with the same MD5. R2 checks each copy's bytes against the source's MD5 as it stores it.
import { type ListedObject, planCopy } from '../copyAssetsFromMinis.ts'

type Env = {
  readonly MINIS_ASSETS: R2Bucket
  readonly MINIS_BRAINSTORM: R2Bucket
  readonly STUDIO_ASSETS: R2Bucket
  /** The bearer the driver calls with (`wrangler secret put COPIER_TOKEN`). */
  readonly COPIER_TOKEN?: string
}

type PageAsk = {
  readonly source: 'assets' | 'brainstorm'
  readonly prefix: string
  readonly cursor?: string
  /** Only compare: report what is missing or differs, copy nothing. */
  readonly verifyOnly?: boolean
}

const PAGE = 200

const hexOf = (bytes: ArrayBuffer | undefined): string =>
  bytes ? [...new Uint8Array(bytes)].map((byte) => byte.toString(16).padStart(2, '0')).join('') : ''

const listedOf = (object: R2Object, etag: string): ListedObject => ({
  key: object.key,
  etag,
  size: object.size,
  contentType: object.httpMetadata?.contentType ?? null,
})

const authorised = (request: Request, token: string | undefined): boolean => {
  if (!token) return false
  const given = new TextEncoder().encode(request.headers.get('authorization') ?? '')
  const expected = new TextEncoder().encode(`Bearer ${token}`)
  return given.byteLength === expected.byteLength && crypto.subtle.timingSafeEqual(given, expected)
}

const copyPage = async (env: Env, ask: PageAsk) => {
  const bucket = ask.source === 'assets' ? env.MINIS_ASSETS : env.MINIS_BRAINSTORM
  const page = await bucket.list({
    prefix: ask.prefix,
    limit: PAGE,
    include: ['httpMetadata'],
    ...(ask.cursor ? { cursor: ask.cursor } : {}),
  })
  const source = page.objects.map((object) => listedOf(object, object.etag))
  const there = (
    await Promise.all(page.objects.map((object) => env.STUDIO_ASSETS.head(object.key)))
  ).flatMap((object) =>
    object ? [listedOf(object, hexOf(object.checksums.md5) || object.etag)] : [],
  )
  const plan = planCopy(source, there)
  const failed: string[] = []
  let bytes = 0
  if (!ask.verifyOnly)
    for (const object of plan.copy) {
      const read = await bucket.get(object.key)
      if (!read) {
        failed.push(`${object.key}: gone from the source`)
        continue
      }
      try {
        await env.STUDIO_ASSETS.put(object.key, read.body, {
          ...(read.httpMetadata ? { httpMetadata: read.httpMetadata } : {}),
          ...(read.customMetadata ? { customMetadata: read.customMetadata } : {}),
          ...(/^[0-9a-f]{32}$/.test(read.etag) ? { md5: read.etag } : {}),
        })
        bytes += object.size
      } catch (error) {
        failed.push(`${object.key}: ${error instanceof Error ? error.message : String(error)}`)
      }
    }
  return {
    listed: source.length,
    listedBytes: source.reduce((total, object) => total + object.size, 0),
    same: plan.same,
    differing: ask.verifyOnly ? plan.copy.map((object) => object.key) : [],
    copied: ask.verifyOnly ? 0 : plan.copy.length - failed.length,
    copiedBytes: bytes,
    failed,
    cursor: page.truncated ? page.cursor : null,
  }
}

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    if (!authorised(request, env.COPIER_TOKEN)) return new Response('unauthorised', { status: 401 })
    if (request.method !== 'POST') return new Response('POST a page', { status: 405 })
    const ask = await request.json<PageAsk>()
    if ((ask.source !== 'assets' && ask.source !== 'brainstorm') || typeof ask.prefix !== 'string')
      return new Response('name a source and a prefix', { status: 400 })
    return Response.json(await copyPage(env, ask))
  },
} satisfies ExportedHandler<Env>
