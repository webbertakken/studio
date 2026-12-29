// A stylesheet reaches the whole app: a class name that two modules came up with dresses the other's markup as well.
import { globSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'

const SOURCE = join(import.meta.dirname, '..', 'src')

/** Names that a module styles for others to wear too; every other name is its module's own. */
const SHARED: ReadonlySet<string> = new Set([
  'invite-form',
  'parameter-tag',
  'row-confirm',
  'row-refusal',
  'stage-art',
  'stage-empty',
  'take',
  'take-prompt',
  'take-words',
  'tile',
  'tile-glyph',
  'tile-words',
  'tiles',
])

/** `modules/make`, `design`, `shell`: who a file belongs to. */
const ownerOf = (file: string) => /^modules\/[^/]+|^[^/]+/.exec(file)?.[0] ?? file

const namesIn = (pattern: string, read: (text: string) => Iterable<string>) => {
  const owners = new Map<string, Set<string>>()
  for (const file of globSync(pattern, { cwd: SOURCE })) {
    if (file.includes('.test.')) continue
    for (const name of read(readFileSync(join(SOURCE, file), 'utf8'))) {
      const known = owners.get(name) ?? new Set<string>()
      owners.set(name, known.add(ownerOf(file)))
    }
  }
  return owners
}

/** The classes that a rule styles wherever they stand: `.song`, `button.song:hover`, never `.desk .song`. */
const styledAnywhere = (css: string) =>
  [...css.replaceAll(/\/\*[\s\S]*?\*\//gu, '').matchAll(/(?:^|[{};])([^{};@]+)\{/gu)]
    .flatMap(([, selectors = '']) => selectors.split(','))
    .flatMap((selector) => /^[a-z]*\.([\w-]+)(?:[:[][^\s>+~]*)?$/u.exec(selector.trim())?.[1] ?? [])

const worn = (markup: string) =>
  [...markup.matchAll(/className="([^"]+)"/gu)].flatMap(([, names = '']) => names.split(/\s+/u))

describe('class names', () => {
  it('are styled by the module that wears them, unless they are shared', () => {
    const styled = namesIn('**/*.css', styledAnywhere)
    const strays = [...namesIn('modules/**/*.tsx', worn)].flatMap(([name, wearers]) => {
      const stylists = [...(styled.get(name) ?? [])]
      const isForAll = SHARED.has(name) || stylists.some((owner) => !owner.startsWith('modules/'))
      return isForAll || stylists.length === 0
        ? []
        : [...wearers]
            .filter((wearer) => !stylists.includes(wearer))
            .map((wearer) => `${name}: worn in ${wearer}, styled in ${stylists.join(' and ')}`)
    })
    expect(strays).toEqual([])
  })
})
