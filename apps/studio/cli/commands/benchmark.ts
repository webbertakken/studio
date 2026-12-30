/**
 * `benchmark push <folder>` (docs/specs/009-generation/audio-judges.md, "Benchmark"): what a benchmark of the judges
 * found goes to the studio, its takes first. It holds private matter: only the owner's agent may bring it in, and only
 * the owner opens its cases.
 */
import { createHash } from 'node:crypto'
import { readFile } from 'node:fs/promises'
import { join } from 'node:path'
import { z } from 'zod'
import { Codec } from '../../src/shared/kernel'
import { judgeBenchmark, JudgeBenchmark } from '../../src/shared/listening/judgeBenchmark'
import { StudioError } from '../client/index'
import { type Command, type CommandContext, usage } from '../registry'

const API = '/api/v1/generation/judge-benchmark'
const FIX = 'yarn studio benchmark push <folder with results.json and audio/>'
/** So many takes are under way at once. */
const AT_ONCE = 6
/** How often it says how far it is. */
const TOLD_EVERY = 100

const read = async (folder: string): Promise<JudgeBenchmark> => {
  const file = join(folder, 'results.json')
  const text = await readFile(file, 'utf8').catch(() => {
    throw usage(`${file} cannot be read`, FIX)
  })
  let value: unknown
  try {
    value = JSON.parse(text)
  } catch {
    throw usage(`${file} is no JSON`, FIX)
  }
  const parsed = judgeBenchmark.safeParse(value)
  if (!parsed.success)
    throw usage(`${file} does not read: ${z.prettifyError(parsed.error).slice(0, 600)}`, FIX)
  return parsed.data
}

const readTake = (folder: string, file: string): Promise<Uint8Array<ArrayBuffer>> => {
  const path = join(folder, 'audio', file)
  return readFile(path).then(
    (bytes) => new Uint8Array(bytes),
    () => {
      throw usage(`${path} cannot be read; the benchmark in the studio is as it was`, FIX)
    },
  )
}

const missingOf = async (
  context: CommandContext,
  files: readonly string[],
): Promise<readonly string[]> => {
  const { missing } = await context
    .client()
    .postJson(
      `${API}/takes/missing`,
      { files },
      Codec.object({ missing: Codec.array(Codec.string) }),
    )
  return missing
}

/** Those that are not there yet; null for whoever is not signed in to the studio. */
const missingIfKnown = async (
  context: CommandContext,
  files: readonly string[],
): Promise<readonly string[] | null> => {
  try {
    return await missingOf(context, files)
  } catch (error) {
    if (error instanceof StudioError && error.kind === 'auth') return null
    throw error
  }
}

const count = new Intl.NumberFormat('en-GB')
const megabytes = (bytes: number): string => `${count.format(Math.round(bytes / 1_000_000))} MB`

/** Every take read and held against its name, as the studio will: so that a push does not stop half way. */
const sizesOf = async (
  folder: string,
  files: readonly string[],
): Promise<ReadonlyMap<string, number>> => {
  const sizes = new Map<string, number>()
  for (const file of files) {
    const bytes = await readTake(folder, file)
    if (createHash('sha256').update(bytes).digest('hex') !== file.split('.')[0])
      throw usage(`${file} holds other bytes than its name says`, FIX)
    sizes.set(file, bytes.length)
  }
  return sizes
}

/** What a push would send, and who would read it; nothing is sent. */
const told = async (context: CommandContext, folder: string, whole: JudgeBenchmark) => {
  const files = JudgeBenchmark.filesOf(whole)
  const sizes = await sizesOf(folder, files)
  const missing = await missingIfKnown(context, files)
  const sum = (some: readonly string[]) =>
    some.reduce((bytes, file) => bytes + (sizes.get(file) ?? 0), 0)
  const json = {
    studio: context.studio,
    judges: whole.judges.length,
    cases: whole.cases.length,
    takes: files.length,
    bytes: sum(files),
    newTakes: missing?.length ?? null,
    newBytes: missing === null ? null : sum(missing),
  }
  return {
    lines: [
      `A push to ${context.studio} would send:`,
      `  the numbers of ${json.judges} judges, which every member reads`,
      `  ${count.format(json.cases)} cases with their briefs, which the owner alone opens`,
      `  ${count.format(json.takes)} takes, ${megabytes(json.bytes)}, which the owner alone hears`,
      json.newTakes === null || json.newBytes === null
        ? '  You are not signed in there, so how many takes it has already is not known.'
        : `  ${count.format(json.newTakes)} of the takes are new there, ${megabytes(json.newBytes)}`,
      'Every take reads and fits its name. Nothing was sent.',
    ],
    json,
  }
}

const bring = async (
  context: CommandContext,
  folder: string,
  files: readonly string[],
): Promise<void> => {
  const waiting = [...files]
  let brought = 0
  const bringNext = async (): Promise<void> => {
    for (let file = waiting.shift(); file !== undefined; file = waiting.shift()) {
      const bytes = await readTake(folder, file)
      await context
        .client()
        .putBytes(
          `${API}/takes/${file}`,
          { bytes, contentType: 'application/octet-stream' },
          Codec.object({ file: Codec.string }),
        )
      brought += 1
      if (brought % TOLD_EVERY === 0) context.say(`  ${brought} of ${files.length} takes`)
    }
  }
  await Promise.all(Array.from({ length: AT_ONCE }, bringNext))
}

const push: Command = {
  path: ['benchmark', 'push'],
  usage: '<folder> [--dry-run]',
  summary: 'brings what a benchmark of the judges found to Models > Benchmarks (the owner’s agent)',
  flags: { 'dry-run': 'says what it would send, and sends nothing' },
  run: async (context) => {
    const [folder] = context.operands
    if (folder === undefined) throw usage('Name the folder of the benchmark', FIX)
    const whole = await read(folder)
    if (context.args.flags['dry-run'] === true) return told(context, folder, whole)
    const files = JudgeBenchmark.filesOf(whole)
    const missing = await missingOf(context, files)
    await bring(context, folder, missing)
    const json = await context
      .client()
      .putJson(API, whole, Codec.object({ judges: Codec.number, cases: Codec.number }))
    return {
      lines: [
        `+ ${json.judges} judges on ${json.cases} cases; ${missing.length} of ${files.length} takes were new`,
        `  ${context.studio}/models/benchmarks`,
      ],
      json,
    }
  },
}

export const benchmarkCommands: ReadonlyArray<Command> = [push]
