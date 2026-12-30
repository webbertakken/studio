/**
 * `benchmark push <folder>` (docs/specs/009-generation/audio-judges.md, "Benchmark"): what a benchmark of the judges
 * found goes to the studio, its takes first. It holds private matter: only the owner's agent may bring it in, and only
 * the owner opens its cases.
 */
import { readFile } from 'node:fs/promises'
import { join } from 'node:path'
import { z } from 'zod'
import { Codec } from '../../src/shared/kernel'
import { judgeBenchmark, JudgeBenchmark } from '../../src/shared/listening/judgeBenchmark'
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

const bring = async (
  context: CommandContext,
  folder: string,
  files: readonly string[],
): Promise<void> => {
  const waiting = [...files]
  let brought = 0
  const bringNext = async (): Promise<void> => {
    for (let file = waiting.shift(); file !== undefined; file = waiting.shift()) {
      const path = join(folder, 'audio', file)
      const bytes = await readFile(path).catch(() => {
        throw usage(`${path} cannot be read; the benchmark in the studio is as it was`, FIX)
      })
      await context
        .client()
        .putBytes(
          `${API}/takes/${file}`,
          { bytes: new Uint8Array(bytes), contentType: 'application/octet-stream' },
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
  usage: '<folder>',
  summary: 'brings what a benchmark of the judges found to Models > Benchmarks (the owner’s agent)',
  run: async (context) => {
    const [folder] = context.operands
    if (folder === undefined) throw usage('Name the folder of the benchmark', FIX)
    const whole = await read(folder)
    const files = JudgeBenchmark.filesOf(whole)
    const client = context.client()
    const { missing } = await client.postJson(
      `${API}/takes/missing`,
      { files },
      Codec.object({ missing: Codec.array(Codec.string) }),
    )
    await bring(context, folder, missing)
    const json = await client.putJson(
      API,
      whole,
      Codec.object({ judges: Codec.number, cases: Codec.number }),
    )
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
