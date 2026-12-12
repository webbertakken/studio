/**
 * Model conversion from the command line (docs/specs/015-studio/model-conversion.md, "The CLI"):
 * `model convert` queues a `model_convert` job for a project on the studio worker and, with `--wait`,
 * prints its gate table; `model download` saves the ONNX file and its report under the model version,
 * after checking the file against the report's sha256.
 */

import { mkdir, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { sleep } from '../../src/shared/kernel'
import { sha256Hex } from '../../src/shared/kernel'
import {
  CONVERSION_POLARITIES,
  decodeConversionReport,
  decodeModelConvertTask,
  ModelConversionAnswer,
  ModelVersion,
  type ConversionReport,
  type ModelConversionStatus,
} from '../../src/shared/types/modelConversion'
import { StudioError, type StudioClient } from '../client/index'
import { table } from '../output'
import { operand, textFlag, usage, type Command, type CommandContext } from '../registry'

const API = '/api/v1/generation/model-conversions'

/** How often a wait reads the conversion: a conversion takes minutes, not seconds. */
export const MODEL_WAIT_POLL_MS = 10_000
/** How long a bare `--wait` waits: a full gate set (34 500 range reads) plus two models scored. */
const WAIT_DEFAULT_SECONDS = 3600

/** The task's defaults (model-conversion.md, "The CLI"); the seed is the guesser's gate seed. */
const TaskDefaults = {
  opset: 13,
  seed: 3577,
  drawingsPerWord: 100,
  referenceCount: 20,
} as const

const statusPath = (gameId: string, id: string) =>
  `${API}/${encodeURIComponent(id)}?project=${encodeURIComponent(gameId)}`

const downloadHint = (gameId: string, id: string) =>
  `yarn studio model download ${gameId} ${id} --out <dir> --prefix <prefix>`

/** A numeric flag as a number (NaN when it is not one, which the task decoder names), or `fallback`. */
const numberFlag = (context: CommandContext, name: string, fallback: number): number => {
  const value = textFlag(context, name)
  return value === null ? fallback : Number(value)
}

const requiredFlag = (context: CommandContext, name: string, fix: string): string => {
  const value = textFlag(context, name)
  if (value === null) throw usage(`--${name} is needed`, fix)
  return value
}

const score = (value: number): string => value.toFixed(4)

/** The report's converter and gate, then one row of accuracies per polarity it was scored on. */
const gateLines = (report: ConversionReport): string[] => {
  const { gate, converter } = report
  const rows = CONVERSION_POLARITIES.flatMap((polarity) => {
    const accuracy = gate.accuracy[polarity]
    return accuracy === undefined
      ? []
      : [
          [
            polarity,
            score(accuracy.onnx.top1),
            score(accuracy.onnx.top5),
            score(accuracy.source.top1),
            score(accuracy.source.top5),
            score(accuracy.onnxRecognised.top1),
            score(accuracy.onnxRecognised.top5),
          ],
        ]
  })
  return [
    `sha256 ${report.sha256}  ${report.bytes} bytes  ${converter.name} ${converter.version} opset ${converter.opset}`,
    `gate ${gate.dataset}  seed ${gate.seed}  ${gate.drawingsPerWord} a word  ${gate.drawings} drawings  ${gate.recognised} recognised`,
    ...table([
      ['polarity', 'onnx top1', 'top5', 'source top1', 'top5', 'recognised top1', 'top5'],
      ...rows,
    ]),
  ]
}

/** A done conversion's report, read strictly: the CLI acts on its sha256 and gate. */
const reportOf = (conversion: ModelConversionStatus): ConversionReport => {
  const decoded = decodeConversionReport(conversion.report)
  if (decoded.ok) return decoded.value
  const { path, message } = decoded.violation
  throw new StudioError(
    'unexpected',
    `Conversion ${conversion.id} has no readable report (${path ?? 'report'}: ${message})`,
  )
}

/** Reads the conversion until it is done or failed, or `seconds` pass. */
const settle = async (
  context: CommandContext,
  client: StudioClient,
  gameId: string,
  id: string,
  seconds: number,
): Promise<ModelConversionStatus> => {
  const until = Date.now() + seconds * 1000
  for (;;) {
    const { conversion } = await client.getJson(
      statusPath(gameId, id),
      ModelConversionAnswer.status,
    )
    if (conversion.status === 'done') return conversion
    if (conversion.status === 'failed') {
      throw new StudioError(
        'unexpected',
        `Conversion ${id} failed: ${conversion.lastError ?? 'no reason given'}`,
        { fix: `yarn studio jobs list --status failed` },
      )
    }
    if (Date.now() >= until) {
      throw new StudioError('unexpected', `Conversion ${id} is not done after ${seconds}s`, {
        fix: `${downloadHint(gameId, id)} once it is done`,
      })
    }
    context.say(`  waiting: ${conversion.status}`)
    await sleep(MODEL_WAIT_POLL_MS)
  }
}

/** `--wait` in seconds (bare: the default), null without it, or a usage error. */
const waitSecondsOf = (context: CommandContext, fix: string): number | null => {
  const wait = context.args.flags.wait
  if (wait === undefined) return null
  const seconds = typeof wait === 'string' ? Number(wait) : WAIT_DEFAULT_SECONDS
  if (!Number.isFinite(seconds) || seconds <= 0) {
    throw usage(`--wait ${String(wait)} is no number of seconds`, fix)
  }
  return seconds
}

const convertCommand: Command = {
  path: ['model', 'convert'],
  usage: '<projectId> --source <hf:repo@sha> --file <name> [--wait] (help lists the rest)',
  summary: 'convert a model to ONNX on the worker, gated',
  flags: {
    source: 'the model: hf:<owner>/<repo>@<full commit sha>',
    file: 'the model file in the repository',
    labels: 'the labels file in the repository',
    opset: `the ONNX opset (default ${TaskDefaults.opset})`,
    seed: `the gate set's seed (default ${TaskDefaults.seed})`,
    'per-word': `gate drawings per label (default ${TaskDefaults.drawingsPerWord})`,
    references: `reference drawings in the report (default ${TaskDefaults.referenceCount})`,
    wait: `wait for the result and print the gate table (default ${WAIT_DEFAULT_SECONDS}s)`,
  },
  run: async (context) => {
    const gameId = operand(context, convertCommand, 0, 'project id')
    const fix = `yarn studio model convert ${gameId} --source hf:<owner>/<repo>@<sha> --file <name>`
    const labels = textFlag(context, 'labels')
    const task = decodeModelConvertTask({
      kind: 'model_convert',
      source: requiredFlag(context, 'source', fix),
      file: requiredFlag(context, 'file', fix),
      ...(labels === null ? {} : { labels }),
      converter: 'tf2onnx',
      opset: numberFlag(context, 'opset', TaskDefaults.opset),
      gateSet: {
        dataset: 'quickdraw-raw',
        drawingsPerWord: numberFlag(context, 'per-word', TaskDefaults.drawingsPerWord),
        seed: numberFlag(context, 'seed', TaskDefaults.seed),
      },
      recipe: 'quickdraw-issue-19',
      polarities: [...CONVERSION_POLARITIES],
      referenceCount: numberFlag(context, 'references', TaskDefaults.referenceCount),
    })
    if (!task.ok) {
      const { path, message } = task.violation
      throw usage(`the task's ${path ?? 'value'} is wrong: ${message}`, fix)
    }
    const waitSeconds = waitSecondsOf(context, `${fix} --wait 3600`)

    const client = context.client()
    const { conversion } = await client.postJson(
      API,
      { projectId: gameId, task: task.value },
      ModelConversionAnswer.queued,
    )
    if (waitSeconds === null) {
      return {
        lines: [
          `${conversion.id}  queued  ${conversion.gameId}`,
          `when done: ${downloadHint(conversion.gameId, conversion.id)}`,
        ],
        json: { conversion },
      }
    }
    const settled = await settle(context, client, gameId, conversion.id, waitSeconds)
    return {
      lines: [
        `${settled.id}  ${settled.status}  ${settled.gameId}`,
        ...gateLines(reportOf(settled)),
        `download: ${downloadHint(settled.gameId, settled.id)}`,
      ],
      json: { conversion: settled },
    }
  },
}

const downloadCommand: Command = {
  path: ['model', 'download'],
  usage: '<projectId> <jobId> --out <dir> --prefix <prefix>',
  summary: 'save a conversion, sha256 checked',
  flags: {
    out: 'the folder to write into (created when missing)',
    prefix: 'the model version prefix, such as qd345 for the Doodle Games guesser',
  },
  run: async (context) => {
    const gameId = operand(context, downloadCommand, 0, 'project id')
    const id = operand(context, downloadCommand, 1, 'job id')
    const fix = `yarn studio model download ${gameId} ${id} --out <dir> --prefix qd345`
    const out = textFlag(context, 'out')
    if (out === null) throw usage('an output folder is needed (--out)', fix)
    const prefix = textFlag(context, 'prefix')
    if (prefix === null) throw usage('a model version prefix is needed (--prefix)', fix)
    if (!ModelVersion.isPrefix(prefix)) {
      throw usage('--prefix is lower-case letters, digits and inner hyphens', fix)
    }

    const client = context.client()
    const { conversion } = await client.getJson(
      statusPath(gameId, id),
      ModelConversionAnswer.status,
    )
    if (conversion.status !== 'done' || conversion.assetPath === null) {
      throw new StudioError(
        'conflict',
        `Conversion ${id} is ${conversion.status}, not done${conversion.lastError === null ? '' : `: ${conversion.lastError}`}`,
        {
          fix:
            conversion.status === 'failed'
              ? `yarn studio model convert ${gameId} --source <hf:repo@revision> --file <name>`
              : 'run this again once it is done',
        },
      )
    }
    const report = reportOf(conversion)
    const bytes = await client.download(conversion.assetPath)
    const digest = await sha256Hex(new Uint8Array(bytes))
    if (digest !== report.sha256 || bytes.byteLength !== report.bytes) {
      throw new StudioError(
        'unexpected',
        `Conversion ${id}: the file's sha256 is not the report's ${report.sha256}: it is ${digest}, ${bytes.byteLength} bytes; nothing was written`,
      )
    }

    const modelVersion = ModelVersion.of(prefix, report.sha256)
    const modelFile = join(out, `${modelVersion}.onnx`)
    const reportFile = join(out, `${modelVersion}.report.json`)
    await mkdir(out, { recursive: true })
    await writeFile(modelFile, bytes)
    await writeFile(reportFile, `${JSON.stringify(conversion.report, null, 2)}\n`)
    return {
      lines: [
        `${modelVersion}  ${bytes.byteLength} bytes  sha256 verified`,
        `saved   ${modelFile}`,
        `saved   ${reportFile}`,
        ...gateLines(report),
      ],
      json: { modelVersion, files: [modelFile, reportFile], conversion },
    }
  },
}

export const modelCommands: ReadonlyArray<Command> = [convertCommand, downloadCommand]
