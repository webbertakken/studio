// Fails when a build holds what must never ship (scripts/buildScan.ts). Run after `vite build`.
import { readdir, readFile } from 'node:fs/promises'
import { join, relative, resolve } from 'node:path'
import { type BuiltFile, scanBuild } from './buildScan.ts'

const appRoot = resolve(import.meta.dirname, '..')
const output = join(appRoot, '.cloudflare/output')

const readAll = async (): Promise<BuiltFile[]> => {
  const entries = await readdir(output, { recursive: true, withFileTypes: true })
  const files = entries.filter((entry) => entry.isFile() && !entry.name.endsWith('.woff2'))
  return Promise.all(
    files.map(async (entry) => {
      const path = join(entry.parentPath, entry.name)
      return { path: relative(appRoot, path), content: await readFile(path, 'utf8') }
    }),
  )
}

const files = await readAll()
if (files.length === 0) {
  process.stderr.write('scan-build: .cloudflare/output is empty; build first\n')
  process.exit(1)
}
const findings = scanBuild(files)
for (const finding of findings)
  process.stderr.write(`scan-build: ${finding.path} holds ${finding.reason}\n`)
process.stdout.write(`scan-build: ${files.length} files scanned, ${findings.length} findings\n`)
process.exit(findings.length === 0 ? 0 : 1)
