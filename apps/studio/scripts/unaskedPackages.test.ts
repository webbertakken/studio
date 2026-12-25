// Rule: architecture.md (Dependencies): a package comes in by an install that somebody asked for.
import { spawnSync } from 'node:child_process'
import { existsSync, readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { describe, expect, it } from 'vitest'

const root = resolve(import.meta.dirname, '../../..')
const read = (file: string) =>
  existsSync(resolve(root, file)) ? readFileSync(resolve(root, file), 'utf8') : ''

/** The lines git finds; none when it finds nothing. */
function linesOf(...search: ReadonlyArray<string>): ReadonlyArray<string> {
  const { status, stdout, stderr } = spawnSync('git', ['grep', ...search], {
    cwd: root,
    encoding: 'utf8',
  })
  if (status !== 0 && status !== 1) throw new Error(`git grep failed: ${stderr}`)
  return stdout.split('\n').filter((line) => line !== '')
}

describe('a package nobody installed', () => {
  // Bun reads its settings from the folder it runs in alone: the root, and where the sketches are served.
  it.each(['.', 'prototypes/explore'])('is an error to Bun in %s', (folder) => {
    expect(read(`${folder}/bunfig.toml`)).toMatch(/^\[install\]\nauto = "disable"$/m)
  })

  it('is asked of an address where nothing can answer, when its name is one of ours', () => {
    const ours = new Set(
      linesOf('-hoE', '^  "name": "@[^/"]+', '--', '*package.json').map((line) =>
        line.slice(line.indexOf('@') + 1),
      ),
    )

    expect([...ours]).toEqual(['studio'])
    expect(read('.yarnrc.yml')).toContain(
      "npmScopes:\n  studio:\n    npmRegistryServer: 'https://not-on-npm.invalid'\n",
    )
  })

  it('is no program a script starts: npx would take the newest there is', () => {
    const commands = ['*package.json', '.github', '.husky', '*.sh']

    expect([
      ...linesOf('-nE', '^[^#]*\\b(npx|bunx|yarn dlx) ', '--', ...commands),
      ...linesOf('-nE', '^[^*/]*[\'"`](npx|bunx)[\'"` ]', '--', '*.ts', '*.mjs', ':!*.test.ts'),
    ]).toEqual([])
  })
})
