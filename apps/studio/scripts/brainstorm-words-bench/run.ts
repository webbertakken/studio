import { mkdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { parseArgs } from 'node:util'
/**
 * Drives the words bench (README.md): by default ten `directions`, five `pictures` and five `ideas` calls
 * against the bench Worker, one at a time, written to `out/<time>.jsonl` with a summary per call.
 * Usage: `yarn workspace @studio/app exec tsx scripts/brainstorm-words-bench/run.ts [--base url] [--model first|second|<model id>] [--no-think] [--neurons-in n --neurons-out n] [--directions n] [--pictures n] [--ideas n]`
 */
import { Codec, type Decoded, isPlainObject, sumBy } from '../../src/shared/kernel'

const { values } = parseArgs({
  options: {
    base: { type: 'string', default: 'http://127.0.0.1:8799' },
    model: { type: 'string', default: 'first' },
    'no-think': { type: 'boolean', default: false },
    // A model's neurons per million tokens (Workers AI pricing), for answers that report tokens only.
    'neurons-in': { type: 'string', default: '0' },
    'neurons-out': { type: 'string', default: '0' },
    directions: { type: 'string', default: '10' },
    pictures: { type: 'string', default: '5' },
    ideas: { type: 'string', default: '5' },
    galleries: { type: 'string', default: '0' },
  },
})

const QUERIES = [
  'How can a small town make its high street lively again?',
  'A card game that teaches fractions',
  'Ways to welcome new players to an online game',
  'Hoe houden we een buurthuis open zonder subsidie?',
  'What would make a rainy playground fun?',
]

const decodeRow = Codec.object({
  call: Codec.string,
  ms: Codec.number,
  ok: Codec.boolean,
  reason: Codec.nullable(Codec.string),
  usage: Codec.nullable(
    Codec.object({
      neurons: Codec.number,
      promptTokens: Codec.number,
      completionTokens: Codec.number,
    }),
  ),
  value: Codec.unknown,
})
type Row = Decoded<typeof decodeRow>

/** The neurons a call spent: as Workers AI reported them, else priced from its tokens. */
const neuronsOf = (row: Row): number => {
  if (row.usage === null) return 0
  if (row.usage.neurons > 0) return row.usage.neurons
  return (
    (row.usage.promptTokens * Number(values['neurons-in']) +
      row.usage.completionTokens * Number(values['neurons-out'])) /
    1_000_000
  )
}

const readRow = (value: unknown): Row => {
  const decoded = decodeRow(value)
  if (!decoded.ok)
    throw new Error(`the bench answered something else: ${decoded.violation.message}`)
  return decoded.value
}

/** The bench query for a call, cycling through the list. */
const queryAt = (index: number): string => QUERIES[index % QUERIES.length] ?? QUERIES.join(' ')

const plan: { call: string; query: string; extra: Record<string, string> }[] = [
  ...Array.from({ length: Number(values.directions) }, (_, index) => ({
    call: 'directions',
    query: queryAt(index),
    extra: {},
  })),
  ...Array.from({ length: Number(values.pictures) }, (_, index) => ({
    call: 'pictures',
    query: queryAt(index),
    extra: { lens: index % 2 === 0 ? 'wide' : 'deep' },
  })),
  ...Array.from({ length: Number(values.ideas) }, (_, index) => ({
    call: 'ideas',
    query: queryAt(index),
    extra: { direction: 'Step back: what is it really for?' },
  })),
]

/** One line of the report. */
const say = (line: string): void => {
  process.stdout.write(`${line}\n`)
}

const rows: (Row & { query: string })[] = []
for (const each of plan) {
  const url = new URL(values.base)
  url.searchParams.set('call', each.call)
  url.searchParams.set('q', each.query)
  url.searchParams.set('model', values.model)
  if (values['no-think']) url.searchParams.set('noThink', '1')
  for (const [key, value] of Object.entries(each.extra)) url.searchParams.set(key, value)
  const row = readRow(await (await fetch(url)).json())
  rows.push({ ...row, query: each.query })
  say(
    `${row.call.padEnd(10)} ${row.ok ? 'ok ' : 'BAD'} ${String(row.ms).padStart(6)} ms ${neuronsOf(row).toFixed(1).padStart(6)} neurons ${row.reason ?? ''}`,
  )
}

const out = join(import.meta.dirname, 'out')
mkdirSync(out, { recursive: true })
const file = join(out, `${new Date().toISOString().replaceAll(':', '-')}.jsonl`)
writeFileSync(file, rows.map((row) => JSON.stringify(row)).join('\n') + '\n')

for (const call of ['directions', 'pictures', 'ideas']) {
  const of = rows.filter((row) => row.call === call)
  const ms = of.map((row) => row.ms).toSorted((a, b) => a - b)
  const neurons = sumBy(of, neuronsOf)
  say(
    `${call}: ${of.filter((row) => row.ok).length}/${of.length} valid, ${ms[0]}-${ms.at(-1)} ms (median ${ms[Math.floor(ms.length / 2)]}), ${(neurons / of.length).toFixed(1)} neurons a call`,
  )
}
/** Words that invite an image model to paint lettering (brainstorming.md, Pictures: Prompts). */
const INVITES_LETTERING =
  /\b(text|letters?|numbers?|signs?|banners?|posters?|labels?|logos?|screens?|captions?|menus?|scoreboards?|writing|written)\b/i

/** The items of an array field of an answer, or none. */
const itemsOf = (value: unknown, field: string): readonly unknown[] => {
  if (!isPlainObject(value)) return []
  const items: unknown = Reflect.get(value, field)
  return Array.isArray(items) ? (items as readonly unknown[]) : []
}

/** The picture prompts of a `pictures` or `ideas` answer. */
const picturePromptsOf = (value: unknown): string[] => {
  const items: readonly unknown[] = [
    ...(Array.isArray(value) ? (value as readonly unknown[]) : []),
    ...itemsOf(value, 'pictures'),
    ...itemsOf(value, 'ideas'),
  ]
  return items.flatMap((item) => {
    if (!isPlainObject(item)) return []
    const prompt: unknown = Reflect.get(item, 'prompt') ?? Reflect.get(item, 'picture')
    return typeof prompt === 'string' ? [prompt] : []
  })
}

const prompts = rows.flatMap((row) => picturePromptsOf(row.value))
const lettered = prompts.filter((prompt) => INVITES_LETTERING.test(prompt))
say(`picture prompts inviting lettering: ${lettered.length}/${prompts.length}`)
for (const prompt of lettered) say(`  ${prompt}`)
/** A name as the reader compares names: letters and digits only, lower case. */
const nameKey = (name: string): string => name.toLowerCase().replaceAll(/[^\p{L}\p{N}]+/gu, '')

// Galleries: four `angles` batches in a row per query, each told the names before, as the route asks.
for (let gallery = 0; gallery < Number(values.galleries); gallery += 1) {
  const query = queryAt(gallery)
  const taken: string[] = []
  let refused = 0
  for (let batch = 0; batch < 4; batch += 1) {
    const url = new URL(values.base)
    url.searchParams.set('call', 'angles')
    url.searchParams.set('q', query)
    url.searchParams.set('model', values.model)
    if (values['no-think']) url.searchParams.set('noThink', '1')
    if (values['no-think']) url.searchParams.set('noThink', '1')
    for (const name of taken) url.searchParams.append('taken', name)
    const row = readRow(await (await fetch(url)).json())
    if (!row.ok) refused += 1
    const names = itemsOf(row.value, 'angles').flatMap((item) => {
      const name: unknown = isPlainObject(item) ? Reflect.get(item, 'name') : null
      return typeof name === 'string' ? [name] : []
    })
    say(
      `angles ${gallery + 1}.${batch + 1} ${row.ok ? 'ok ' : 'BAD'} ${String(row.ms).padStart(6)} ms ${neuronsOf(row).toFixed(1).padStart(6)} neurons ${row.reason ?? names.join('; ')}`,
    )
    taken.push(...names)
  }
  const distinct = new Set(taken.map(nameKey)).size
  say(
    `gallery ${gallery + 1}: ${distinct} distinct of ${taken.length} names, ${refused} refused (${query})`,
  )
}
say(`written ${file}`)
