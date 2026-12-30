// Rule: architecture.md (Dependencies): no version younger than three days enters a lock file.
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { describe, expect, it } from 'vitest'

const read = (file: string) => readFileSync(resolve(import.meta.dirname, '../../..', file), 'utf8')
const settings = read('.yarnrc.yml')
const locks = ['yarn.lock', 'prototypes/directions/yarn.lock'].map(read)

/** What stands under `npmPreapprovedPackages` and is not one exact version, `- name@1.2.3`. */
function openExceptions(yaml: string): string[] {
  const [, list = ''] = /^npmPreapprovedPackages:(.*(?:\n(?:[ \t#-].*)?)*)/m.exec(yaml) ?? []
  const exact = /^- (['"]?)(@[\w.-]+\/)?[\w.-]+@\d+\.\d+\.\d+(-[\w.-]+)?\1$/
  return list
    .split('\n')
    .map((line) => line.replace(/(^|\s)#.*/, '').trim())
    .filter((line) => line !== '' && !exact.test(line))
}

/** The names under `npmScopes`. */
function scopes(yaml: string): string[] {
  const [, list = ''] = /^npmScopes:(.*(?:\n(?:[ \t#].*)?)*)/m.exec(yaml) ?? []
  return [...list.matchAll(/^ {2}([\w.-]+):/gm)].map((match) => match[1] ?? '')
}

/** The tags a lock file asks for a version by, except `latest`: Yarn holds a version behind any other to no age. */
function tagsAskedFor(lock: string): string[] {
  const asked = (lock.match(/^\S.*:$/gm) ?? []).join('\n')
  return [...asked.matchAll(/@npm:(?:[^",]+@)?(?!latest\b|v\d)([a-z][\w.-]+)(?=[",])/gi)].map(
    (match) => match[0],
  )
}

describe('the age of a package', () => {
  it('holds back every version younger than three days, in every scope', () => {
    const ages = [...settings.matchAll(/npmMinimalAgeGate: *(.*)/g)].map((match) => match[1])

    // Yarn gives a scope that names no age one day, whatever stands above it.
    expect(ages).toEqual(['3d', ...scopes(settings).map(() => '3d')])
  })

  it('knows the scopes of the settings', () => {
    const yaml = "npmScopes:\n  a:\n    npmRegistryServer: 'x'\n\n  b:\n    c: 1\nd: 2"

    expect(scopes(yaml)).toEqual(['a', 'b'])
  })

  it('names one exact version in each exception', () => {
    expect(openExceptions(settings)).toEqual([])
  })

  it.each(['[pkg]', '\n  - pkg', "\n- '@scope/*'", '\n  - pkg@^1.2.3', "\n  - 'pkg@1.2.3 || >=0'"])(
    'refuses an exception that leaves the version open: %j',
    (list) => {
      expect(openExceptions(`npmPreapprovedPackages: ${list}\nnodeLinker: pnp`)).toHaveLength(1)
    },
  )

  it('lets in one exact version', () => {
    const list = "\n  # The advisory it fixes.\n  - pkg@1.2.3\n  - '@scope/pkg@1.2.3-rc.1'\n"

    expect(openExceptions(`npmPreapprovedPackages:${list}\nnodeLinker: pnp`)).toEqual([])
  })

  it('asks for no version by a tag Yarn holds to no age', () => {
    expect(locks.flatMap(tagsAskedFor)).toEqual([])
  })

  it('knows such a tag from a range', () => {
    const lock =
      '"a@npm:latest, a@npm:^1.0.0":\n"b@npm:canary":\n"c@npm:@d/e@next, c@npm:v1.2.3":\n'

    expect(tagsAskedFor(lock)).toEqual(['@npm:canary', '@npm:@d/e@next'])
  })
})
