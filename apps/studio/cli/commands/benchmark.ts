/**
 * `benchmark push <folder>` (docs/specs/009-generation/audio-judges.md, "Benchmark", and picture-benchmark.md): what a
 * benchmark of the judges or of picture models found goes to the studio, its files first. It holds private matter: only
 * the owner's agent may bring it in, and only the owner opens its cases.
 */
import { createHash } from 'node:crypto'
import { existsSync } from 'node:fs'
import { readFile } from 'node:fs/promises'
import { join } from 'node:path'
import { z } from 'zod'
import { Codec } from '../../src/shared/kernel'
import { StudioError } from '../client/index'
import { type Command, type CommandContext, usage } from '../registry'
import { counted, type Held, type Matter, MATTERS } from './benchmarkMatter'
import { standingsCommand } from './benchmarkStandings'

const FIX =
  'yarn studio benchmark push <folder with results.json and audio/, or pictures.json and pictures/>'
/** So many files are under way at once. */
const AT_ONCE = 6
/** How often it says how far it is. */
const TOLD_EVERY = 100

type Push = { readonly folder: string; readonly matter: Matter; readonly held: Held }

const read = async (folder: string): Promise<Push> => {
  const matter = existsSync(join(folder, MATTERS.pictures.results))
    ? MATTERS.pictures
    : MATTERS.judges
  const file = join(folder, matter.results)
  const text = await readFile(file, 'utf8').catch(() => {
    throw usage(`${file} cannot be read`, FIX)
  })
  let value: unknown
  try {
    value = JSON.parse(text)
  } catch {
    throw usage(`${file} is no JSON`, FIX)
  }
  const parsed = matter.read(value)
  if (!parsed.success)
    throw usage(`${file} does not read: ${z.prettifyError(parsed.error).slice(0, 600)}`, FIX)
  return { folder, matter, held: parsed.data }
}

const readOne = ({ folder, matter }: Push, file: string): Promise<Uint8Array<ArrayBuffer>> => {
  const path = join(folder, matter.folder, file)
  return readFile(path).then(
    (bytes) => new Uint8Array(bytes),
    () => {
      throw usage(`${path} cannot be read; the benchmark in the studio is as it was`, FIX)
    },
  )
}

const missingOf = async (
  context: CommandContext,
  { matter, held }: Push,
): Promise<readonly string[]> => {
  if (held.files.length === 0) return []
  const { missing } = await context
    .client()
    .postJson(
      `${matter.api}/${matter.file}s/missing`,
      { files: held.files },
      Codec.object({ missing: Codec.array(Codec.string) }),
    )
  return missing
}

/** Those that are not there yet; null for whoever is not signed in to the studio. */
const missingIfKnown = async (
  context: CommandContext,
  push: Push,
): Promise<readonly string[] | null> => {
  try {
    return await missingOf(context, push)
  } catch (error) {
    if (error instanceof StudioError && error.kind === 'auth') return null
    throw error
  }
}

const megabytes = (bytes: number): string =>
  `${new Intl.NumberFormat('en-GB').format(Math.round(bytes / 1_000_000))} MB`

/** Every file read and held against its name, as the studio will: so that a push does not stop half way. */
const sizesOf = async (push: Push): Promise<ReadonlyMap<string, number>> => {
  const sizes = new Map<string, number>()
  for (const file of push.held.files) {
    const bytes = await readOne(push, file)
    if (createHash('sha256').update(bytes).digest('hex') !== file.split('.')[0])
      throw usage(`${file} holds other bytes than its name says`, FIX)
    sizes.set(file, bytes.length)
  }
  return sizes
}

/** What a push would send, and who would read it; nothing is sent. */
const told = async (context: CommandContext, push: Push) => {
  const { matter, held } = push
  const sizes = await sizesOf(push)
  const missing = await missingIfKnown(context, push)
  const sum = (some: readonly string[]) =>
    some.reduce((bytes, file) => bytes + (sizes.get(file) ?? 0), 0)
  return {
    lines: [
      `A push to ${context.studio} would send:`,
      ...held.tells.map((line) => `  ${line}`),
      `  ${counted(held.files.length, matter.file)}, ${megabytes(sum(held.files))}, ${matter.opened}`,
      missing === null
        ? `  You are not signed in there, so how many ${matter.file}s it has already is not known.`
        : `  ${missing.length} of the ${matter.file}s are new there, ${megabytes(sum(missing))}`,
      `Every ${matter.file} reads and fits its name. Nothing was sent.`,
    ],
    json: {
      studio: context.studio,
      ...held.counts,
      files: held.files.length,
      bytes: sum(held.files),
      newFiles: missing?.length ?? null,
      newBytes: missing === null ? null : sum(missing),
    },
  }
}

const bring = async (
  context: CommandContext,
  push: Push,
  files: readonly string[],
): Promise<void> => {
  const { matter } = push
  const waiting = [...files]
  let brought = 0
  const bringNext = async (): Promise<void> => {
    for (let file = waiting.shift(); file !== undefined; file = waiting.shift()) {
      const bytes = await readOne(push, file)
      await context
        .client()
        .putBytes(
          `${matter.api}/${matter.file}s/${file}`,
          { bytes, contentType: 'application/octet-stream' },
          Codec.object({ file: Codec.string }),
        )
      brought += 1
      if (brought % TOLD_EVERY === 0) context.say(`  ${brought} of ${files.length} ${matter.file}s`)
    }
  }
  await Promise.all(Array.from({ length: AT_ONCE }, bringNext))
}

const push: Command = {
  path: ['benchmark', 'push'],
  usage: '<folder> [--dry-run]',
  summary:
    'brings what a benchmark of judges or of picture models found to Benchmarks (the owner’s agent)',
  flags: { 'dry-run': 'says what it would send, and sends nothing' },
  run: async (context) => {
    const [folder] = context.operands
    if (folder === undefined) throw usage('Name the folder of the benchmark', FIX)
    const found = await read(folder)
    if (context.args.flags['dry-run'] === true) return told(context, found)
    const { matter, held } = found
    const missing = await missingOf(context, found)
    await bring(context, found, missing)
    await context.client().putJson(matter.api, held.body, Codec.unknown)
    return {
      lines: [
        `+ ${held.brought}; ${new Intl.NumberFormat('en-GB').format(missing.length)} of ${counted(held.files.length, matter.file)} were new`,
        `  ${context.studio}/benchmarks`,
      ],
      json: { ...held.counts, files: held.files.length, newFiles: missing.length },
    }
  },
}

export const benchmarkCommands: ReadonlyArray<Command> = [push, standingsCommand]
