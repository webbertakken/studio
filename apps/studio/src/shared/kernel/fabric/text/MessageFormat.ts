import { unreachable } from '../patterns/unreachable'
import type { Locale } from './Locale'
import { NumberText } from './NumberText'
import { PluralCategory } from './PluralCategory'

/**
 * A small ICU message formatter for the string catalogues (docs/specs/027-language/string-catalogue.md):
 * `{name}` placeholders, `{n, plural, =0 {…} one {…} other {…}}` and `{n, selectordinal, one {#st} …}` with `#`
 * as the count, written in the locale's digits ("1,234", "1.234"), and `{x, select, a {…} other {…}}`, nested.
 * Plural categories come from `PluralCategory` in the locale, British English by default. Apostrophes are plain
 * text, since Dutch writes "foto's".
 */
export type MessageParams = Readonly<Record<string, string | number | boolean>>

/**
 * A rendered sentence in pieces: its text, and each `{name}` placeholder as a slot with the text it would read,
 * so a caller can put an element (a link, a name) where the sentence names it.
 */
export type MessagePart = string | { readonly slot: string; readonly text: string }

type ChoiceType = 'plural' | 'selectordinal' | 'select'

const choiceType = (word: string): ChoiceType =>
  word === 'plural' || word === 'selectordinal' ? word : 'select'

/** The category of a count (`plural`) or a place (`selectordinal`) in the locale. */
const pluralCategoryOf = (
  type: 'plural' | 'selectordinal',
  count: number,
  locale: Locale,
): string =>
  type === 'plural' ? PluralCategory.cardinal(count, locale) : PluralCategory.ordinal(count, locale)

type Node =
  | { readonly kind: 'text'; readonly value: string }
  | { readonly kind: 'arg'; readonly name: string }
  | { readonly kind: 'count' }
  | {
      readonly kind: 'choice'
      readonly name: string
      readonly type: ChoiceType
      readonly branches: ReadonlyMap<string, readonly Node[]>
    }

class Parser {
  private index = 0
  private readonly source: string

  constructor(source: string) {
    this.source = source
  }

  parse(): Node[] {
    const nodes = this.message(false)
    if (this.index < this.source.length) throw new Error(`Unbalanced braces in "${this.source}"`)
    return nodes
  }

  private message(inPlural: boolean): Node[] {
    const nodes: Node[] = []
    let text = ''
    const flush = () => {
      if (text !== '') nodes.push({ kind: 'text', value: text })
      text = ''
    }
    while (this.index < this.source.length) {
      const char = this.source.charAt(this.index)
      if (char === '}') break
      if (char === '{') {
        flush()
        nodes.push(this.argument())
      } else if (char === '#' && inPlural) {
        flush()
        nodes.push({ kind: 'count' })
        this.index += 1
      } else {
        text += char
        this.index += 1
      }
    }
    flush()
    return nodes
  }

  private argument(): Node {
    this.index += 1
    const close = this.source.indexOf('}', this.index)
    const comma = this.source.indexOf(',', this.index)
    if (close === -1) throw new Error(`Unbalanced braces in "${this.source}"`)
    if (comma === -1 || comma > close) {
      const name = this.source.slice(this.index, close).trim()
      this.index = close + 1
      return { kind: 'arg', name }
    }
    const name = this.source.slice(this.index, comma).trim()
    const typeEnd = this.source.indexOf(',', comma + 1)
    const type = choiceType(this.source.slice(comma + 1, typeEnd).trim())
    this.index = typeEnd + 1
    const branches = new Map<string, readonly Node[]>()
    for (;;) {
      this.skipSpaces()
      const char = this.source.charAt(this.index)
      if (char === '}') {
        this.index += 1
        return { kind: 'choice', name, type, branches }
      }
      if (char === '') throw new Error(`Unbalanced braces in "${this.source}"`)
      const open = this.source.indexOf('{', this.index)
      const selector = this.source.slice(this.index, open).trim()
      this.index = open + 1
      branches.set(selector, this.message(type !== 'select'))
      if (this.source.charAt(this.index) !== '}')
        throw new Error(`Unbalanced braces in "${this.source}"`)
      this.index += 1
    }
  }

  private skipSpaces(): void {
    while (this.source.charAt(this.index) === ' ') this.index += 1
  }
}

function render(
  nodes: readonly Node[],
  params: MessageParams,
  count: number | null,
  locale: Locale,
): MessagePart[] {
  return nodes.flatMap((node): MessagePart[] => {
    switch (node.kind) {
      case 'text':
        return [node.value]
      case 'count':
        return [count === null ? '#' : NumberText.format(count, locale)]
      case 'arg': {
        const value = params[node.name]
        if (value === undefined) throw new Error(`Missing parameter "${node.name}"`)
        return [{ slot: node.name, text: String(value) }]
      }
      case 'choice': {
        const value = params[node.name]
        if (value === undefined) throw new Error(`Missing parameter "${node.name}"`)
        const selector = String(value)
        const counted = node.type !== 'select'
        const category = counted ? pluralCategoryOf(node.type, Number(value), locale) : selector
        const branch =
          node.branches.get(`=${selector}`) ??
          node.branches.get(category) ??
          node.branches.get('other')
        if (branch === undefined) throw new Error(`No branch for "${selector}" in ${node.name}`)
        return render(branch, params, counted ? Number(value) : count, locale)
      }
      default:
        return unreachable(node)
    }
  })
}

/** Adjacent text joined, so a sentence with no slot is one string. */
const joined = (parts: readonly MessagePart[]): MessagePart[] =>
  parts.reduce<MessagePart[]>((runs, part) => {
    const last = runs.at(-1)
    if (typeof part === 'string' && typeof last === 'string') runs[runs.length - 1] = last + part
    else if (part !== '') runs.push(part)
    return runs
  }, [])

const textOf = (part: MessagePart): string => (typeof part === 'string' ? part : part.text)

function collect(nodes: readonly Node[], names: string[]): void {
  for (const node of nodes) {
    if (node.kind === 'arg' || node.kind === 'choice') {
      if (!names.includes(node.name)) names.push(node.name)
    }
    if (node.kind === 'choice') for (const branch of node.branches.values()) collect(branch, names)
  }
}

export const MessageFormat = {
  format: (template: string, params: MessageParams, locale: Locale): string =>
    render(new Parser(template).parse(), params, null, locale).map(textOf).join(''),

  /** The sentence in pieces (`MessagePart`): its text runs, and each placeholder as a slot. */
  parts: (template: string, params: MessageParams, locale: Locale): readonly MessagePart[] =>
    joined(render(new Parser(template).parse(), params, null, locale)),

  /** The placeholder names a template reads, in order of first use. */
  parameters: (template: string): string[] => {
    const names: string[] = []
    collect(new Parser(template).parse(), names)
    return names
  },
} as const
