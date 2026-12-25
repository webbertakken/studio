// Rule: architecture.md (Dependencies): no version younger than three days enters a lock file.
import { readFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { describe, expect, it } from 'vitest'

const settings = readFileSync(join(resolve(import.meta.dirname, '../../..'), '.yarnrc.yml'), 'utf8')

describe('the age of a package', () => {
  it('holds back every version younger than three days, in every scope', () => {
    const ages = [...settings.matchAll(/npmMinimalAgeGate: *(.*)/g)].map((match) => match[1])

    expect(ages).toEqual(['3d'])
  })

  it('names one exact version in each exception', () => {
    const [, list = ''] = /^npmPreapprovedPackages:((?:\n[ #].*)*)/m.exec(settings) ?? []
    const entries = [...list.matchAll(/^ *- *['"]?([^'"\s]+)/gm)].map((match) => match[1] ?? '')

    expect(entries.filter((entry) => !/.@\d+\.\d+\.\d+/.test(entry))).toEqual([])
  })
})
