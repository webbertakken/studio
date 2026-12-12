// Copies the studio's files from the minis studio's buckets into studio-assets (scripts/copyAssetsFromMinis.ts),
// through the one-off copier Worker (scripts/assetCopier), which is bound to all three buckets: the Cloudflare API
// allows 1,200 calls in five minutes for the whole token, too few for twelve thousand objects.
//
//   wrangler deploy -c <abs>/scripts/assetCopier/wrangler.jsonc, then `wrangler secret put COPIER_TOKEN -c ...`, both
//   from a folder outside apps/studio: inside it, wrangler follows the app's .wrangler/deploy redirect to takken-studio.
//   COPIER_URL=https://studio-asset-copier.<subdomain>.workers.dev COPIER_TOKEN=... node scripts/copy-assets-from-minis.ts
//   ... --verify   (compares only: every source object must be there with its MD5)
//   wrangler delete -c <abs>/scripts/assetCopier/wrangler.jsonc, from outside apps/studio too
//
// It only adds; run it again at any time. Writes its report under ~/.local/share/studio-split/<run>/.
import { mkdirSync, writeFileSync } from 'node:fs'
import { homedir } from 'node:os'
import { join } from 'node:path'
import { ASSET_SOURCES } from './copyAssetsFromMinis.ts'

const verify = process.argv.includes('--verify')
const copierUrl = process.env.COPIER_URL
const copierToken = process.env.COPIER_TOKEN
if (!copierUrl || !copierToken) throw new Error('COPIER_URL and COPIER_TOKEN are not set')
const ATTEMPTS = 5

type Page = {
  readonly listed: number
  readonly listedBytes: number
  readonly same: number
  readonly differing: ReadonlyArray<string>
  readonly copied: number
  readonly copiedBytes: number
  readonly failed: ReadonlyArray<string>
  readonly cursor: string | null
}

const run = join(
  homedir(),
  '.local/share/studio-split',
  `${new Date().toISOString().replaceAll(':', '-')}-assets-${verify ? 'verify' : 'copy'}`,
)
mkdirSync(run, { recursive: true })
const log = (line: string) => {
  process.stdout.write(`${line}\n`)
  writeFileSync(join(run, 'report.txt'), `${line}\n`, { flag: 'a' })
}

/** One page, tried again on an error with a growing pause. */
const page = async (body: object): Promise<Page> => {
  for (let attempt = 1; ; attempt++) {
    const response = await fetch(copierUrl, {
      method: 'POST',
      headers: { Authorization: `Bearer ${copierToken}`, 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    })
    if (response.ok) return response.json<Page>()
    const reason = `HTTP ${response.status} ${(await response.text()).slice(0, 200)}`
    if (attempt === ATTEMPTS) throw new Error(`The copier refused a page: ${reason}`)
    log(`  page refused (${reason}); trying again`)
    await new Promise((resolve) => setTimeout(resolve, attempt * 5_000))
  }
}

let broken = false
for (const source of ASSET_SOURCES) {
  for (const prefix of source.prefixes) {
    const total = { listed: 0, listedBytes: 0, same: 0, copied: 0, copiedBytes: 0 }
    const problems: string[] = []
    let cursor: string | null = null
    do {
      const answer: Page = await page({
        source: source.id,
        prefix,
        verifyOnly: verify,
        ...(cursor ? { cursor } : {}),
      })
      total.listed += answer.listed
      total.listedBytes += answer.listedBytes
      total.same += answer.same
      total.copied += answer.copied
      total.copiedBytes += answer.copiedBytes
      problems.push(...answer.failed, ...answer.differing.map((key) => `${key}: not there`))
      cursor = answer.cursor
    } while (cursor)
    log(
      `${source.bucket}/${prefix}: ${total.listed} objects (${total.listedBytes} bytes), ${total.same} there with the same MD5, ` +
        `${total.copied} copied (${total.copiedBytes} bytes), ${problems.length} problems`,
    )
    for (const problem of problems.slice(0, 20)) log(`  ${problem}`)
    if (problems.length > 0) broken = true
  }
}
log(broken ? 'FAILED: run it again; it copies only what is missing' : verify ? 'VERIFIED' : 'DONE')
process.exitCode = broken ? 1 : 0
