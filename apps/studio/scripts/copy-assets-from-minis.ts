// Copies the studio's files from the minis studio's buckets into studio-assets (scripts/copyAssetsFromMinis.ts).
// `--dry-run` lists and plans only; without it, it copies what the plan names, eight at a time, then lists the
// destination again and verifies every source object's MD5 there. Run it again at any time: it only adds.
// Needs CLOUDFLARE_API_TOKEN. Writes its report under ~/.local/share/studio-split/<run>/.
import { createHash } from 'node:crypto'
import { mkdirSync, writeFileSync } from 'node:fs'
import { homedir } from 'node:os'
import { join } from 'node:path'
import {
  ASSET_DESTINATION,
  ASSET_SOURCES,
  type AssetSource,
  type ListedObject,
  planCopy,
  verifyCopy,
} from './copyAssetsFromMinis.ts'

const ACCOUNT = '56af47fda5f6c4707d5779c5b1da06f2'
const API = `https://api.cloudflare.com/client/v4/accounts/${ACCOUNT}/r2/buckets`
const CONCURRENCY = 8
const ATTEMPTS = 4

const dryRun = process.argv.includes('--dry-run')
const token = process.env.CLOUDFLARE_API_TOKEN
if (!token) throw new Error('CLOUDFLARE_API_TOKEN is not set')

const run = join(
  homedir(),
  '.local/share/studio-split',
  `${new Date().toISOString().replaceAll(':', '-')}-assets-${dryRun ? 'dry-run' : 'copy'}`,
)
mkdirSync(run, { recursive: true })
const log = (line: string) => {
  process.stdout.write(`${line}\n`)
  writeFileSync(join(run, 'report.txt'), `${line}\n`, { flag: 'a' })
}

const headersOf = (jurisdiction: string | undefined, extra: Record<string, string> = {}) => ({
  Authorization: `Bearer ${token}`,
  ...(jurisdiction ? { 'cf-r2-jurisdiction': jurisdiction } : {}),
  ...extra,
})

/** A call to the R2 API, tried again on a 429 or a 5xx with a growing pause. */
const call = async (url: string, init: RequestInit): Promise<Response> => {
  for (let attempt = 1; ; attempt++) {
    const response = await fetch(url, init)
    if (response.ok || attempt === ATTEMPTS || (response.status !== 429 && response.status < 500))
      return response
    await new Promise((resolve) => setTimeout(resolve, attempt * 2_000))
  }
}

type Listing = {
  readonly success: boolean
  readonly errors: unknown[]
  readonly result: Array<{
    key: string
    etag: string
    size: number
    http_metadata?: { contentType?: string }
  }>
  readonly result_info?: { cursor?: string; is_truncated?: boolean | string }
}

const list = async (
  bucket: string,
  prefix: string,
  jurisdiction?: string,
): Promise<ListedObject[]> => {
  const objects: ListedObject[] = []
  let cursor = ''
  for (;;) {
    const query = new URLSearchParams({ per_page: '1000', prefix })
    if (cursor) query.set('cursor', cursor)
    const response = await call(`${API}/${bucket}/objects?${query.toString()}`, {
      headers: headersOf(jurisdiction),
    })
    const body = await response.json<Listing>()
    if (!response.ok || !body.success)
      throw new Error(`Listing ${bucket}/${prefix}: ${JSON.stringify(body.errors)}`)
    for (const each of body.result)
      objects.push({
        key: each.key,
        etag: each.etag,
        size: each.size,
        contentType: each.http_metadata?.contentType ?? null,
      })
    cursor = body.result_info?.cursor ?? ''
    if (String(body.result_info?.is_truncated) !== 'true' || !cursor) return objects
  }
}

const objectUrl = (bucket: string, key: string) =>
  `${API}/${bucket}/objects/${key.split('/').map(encodeURIComponent).join('/')}`

/** Copies one object; answers the MD5 of the bytes it copied. */
const copyOne = async (source: AssetSource, object: ListedObject): Promise<string> => {
  const read = await call(objectUrl(source.bucket, object.key), {
    headers: headersOf(source.jurisdiction),
  })
  if (!read.ok) throw new Error(`Reading ${source.bucket}/${object.key}: HTTP ${read.status}`)
  const bytes = new Uint8Array(await read.arrayBuffer())
  const written = await call(objectUrl(ASSET_DESTINATION, object.key), {
    method: 'PUT',
    headers: headersOf(undefined, object.contentType ? { 'Content-Type': object.contentType } : {}),
    body: bytes,
  })
  if (!written.ok)
    throw new Error(`Writing ${ASSET_DESTINATION}/${object.key}: HTTP ${written.status}`)
  return createHash('md5').update(bytes).digest('hex')
}

/** Runs the copies `CONCURRENCY` at a time, naming each failure; the run fails once all are tried. */
const copyAll = async (source: AssetSource, objects: ReadonlyArray<ListedObject>) => {
  const md5s = new Map<string, string>()
  const failures: string[] = []
  let next = 0
  const lane = async () => {
    for (let index = next++; index < objects.length; index = next++) {
      const object = objects[index]
      if (!object) continue
      try {
        md5s.set(object.key, await copyOne(source, object))
      } catch (error) {
        failures.push(`${object.key}: ${error instanceof Error ? error.message : String(error)}`)
      }
      if ((index + 1) % 500 === 0) log(`  ${index + 1} of ${objects.length} tried`)
    }
  }
  await Promise.all(Array.from({ length: CONCURRENCY }, lane))
  return { md5s, failures }
}

let broken = false
for (const source of ASSET_SOURCES) {
  for (const prefix of source.prefixes) {
    const from = await list(source.bucket, prefix, source.jurisdiction)
    const there = await list(ASSET_DESTINATION, prefix)
    const plan = planCopy(from, there)
    const bytes = plan.copy.reduce((total, object) => total + object.size, 0)
    log(
      `${source.bucket}/${prefix}: ${from.length} objects, ${plan.same} already there, ${plan.copy.length} to copy (${bytes} bytes)`,
    )
    if (dryRun) continue
    const { md5s, failures } = await copyAll(source, plan.copy)
    for (const failure of failures) log(`  failed ${failure}`)
    const missing = verifyCopy(from, await list(ASSET_DESTINATION, prefix), (key) => md5s.get(key))
    const sourceBytes = from.reduce((total, object) => total + object.size, 0)
    log(
      `  verified: ${from.length - missing.length} of ${from.length} objects (${sourceBytes} bytes) hold the source's MD5`,
    )
    for (const key of missing.slice(0, 20)) log(`  not verified ${key}`)
    if (missing.length > 0 || failures.length > 0) broken = true
  }
}
log(broken ? 'FAILED: run it again; it copies only what is missing' : 'DONE')
process.exitCode = broken ? 1 : 0
