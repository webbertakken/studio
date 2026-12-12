// Rules: architecture.md (Shape): the Worker's `fetch` is called on its own. Handed on bare as a field
// (`fetcher: fetch`) and called as `world.fetcher(...)`, workerd refuses it with "Illegal invocation".
import { readdirSync, readFileSync } from 'node:fs'
import { join, relative, resolve } from 'node:path'
import { describe, expect, it } from 'vitest'

const appRoot = resolve(import.meta.dirname, '..')

/** `fetch` handed on bare as an object field: `name: fetch`. */
const BARE_FETCH = /\b\w+:\s*fetch\s*(?:,|\}|$)/

const sourcesUnder = (folder: string): string[] =>
  readdirSync(join(appRoot, folder), { recursive: true, withFileTypes: true })
    .filter(
      (entry) => entry.isFile() && /\.tsx?$/.test(entry.name) && !/\.test\.tsx?$/.test(entry.name),
    )
    .map((entry) => join(entry.parentPath, entry.name))

describe('the Worker hands fetch on bound', () => {
  it('never hands the bare fetch to be called as a method', () => {
    const found = sourcesUnder('src').flatMap((file) =>
      readFileSync(file, 'utf8')
        .split('\n')
        .flatMap((line, index) =>
          BARE_FETCH.test(line) ? [`${relative(appRoot, file)}:${index + 1}: ${line.trim()}`] : [],
        ),
    )
    expect(found).toEqual([])
  })
})
