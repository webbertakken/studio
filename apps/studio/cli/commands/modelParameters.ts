/**
 * `model params <model>`, `model param set <model> <key> <value> --reason` and `model param clear <model> <key>
 * --reason`: a model's parameters (models-and-profiles.md, "Parameters"). Each shows its original default, the team's
 * override and the current one; set and clear change only the override, checked against the schema before anything is
 * sent, and the studio audits every change.
 */

import { Codec } from '../../src/shared/kernel'
import {
  decodeModelParametersView,
  type ModelParametersView,
  ModelParameters,
  type ParameterDefault,
  type ParameterValue,
} from '../../src/shared/types/modelParameters'
import type { StudioClient } from '../client/index'
import { table } from '../output'
import { operand, textFlag, usage, type Command, type CommandContext } from '../registry'

const pathOf = (modelId: string) =>
  `/api/v1/generation/models/${encodeURIComponent(modelId)}/parameters`

const viewOf = (client: StudioClient, modelId: string): Promise<ModelParametersView> =>
  client.getJson(pathOf(modelId), decodeModelParametersView)

const said = (entry: ParameterDefault, value: ParameterValue | null): string =>
  ModelParameters.words(entry.parameter, value)

/** The parameter `key` of a model's view, or a usage error naming the keys it has. */
const entryOrThrow = (view: ModelParametersView, key: string, fix: string): ParameterDefault => {
  const entry = view.parameters.find((candidate) => candidate.parameter.key === key)
  if (entry !== undefined) return entry
  const keys = view.parameters.map((candidate) => candidate.parameter.key).join(', ') || 'none'
  throw usage(`${key} is no parameter of ${view.modelId}; it takes ${keys}`, fix)
}

const reasonOrThrow = (context: CommandContext, fix: string): string => {
  const reason = textFlag(context, 'reason')
  if (reason === null) throw usage('A reason is required to change a model default', fix)
  return reason
}

/** Send the override and echo the change; `--dry-run` only echoes it. */
const change = async (
  context: CommandContext,
  modelId: string,
  entry: ParameterDefault,
  value: ParameterValue | null,
  reason: string,
) => {
  const key = entry.parameter.key
  const to =
    value === null
      ? `${said(entry, entry.original)} (original)`
      : `${said(entry, value)} (original ${said(entry, entry.original)})`
  const line = `~ ${modelId} ${key} ${said(entry, entry.current)} -> ${to} · reason: ${reason}`
  if (context.args.flags['dry-run'] === true) {
    return {
      lines: [`would ${line} (dry run; nothing was sent)`],
      json: { dryRun: true, modelId, key, value, reason },
    }
  }
  const answer = await context
    .client()
    .putJson(`${pathOf(modelId)}/${encodeURIComponent(key)}`, { value, reason }, Codec.unknown)
  return { lines: [line], json: answer }
}

const paramsCommand: Command = {
  path: ['model', 'params'],
  usage: '<model>',
  summary: "a model's parameters: original default, the team's override, current value",
  run: async (context) => {
    const modelId = operand(context, paramsCommand, 0, 'model id')
    const view = await viewOf(context.client(), modelId)
    if (view.parameters.length === 0) {
      return { lines: [`${modelId} declares no parameters.`], json: view }
    }
    return {
      lines: table([
        ['key', 'level', 'original', 'override', 'current'],
        ...view.parameters.map((entry) => [
          entry.parameter.key,
          entry.parameter.level,
          said(entry, entry.original),
          entry.override === null ? '-' : said(entry, entry.override),
          said(entry, entry.current),
        ]),
      ]),
      json: view,
    }
  },
}

const paramSetCommand: Command = {
  path: ['model', 'param', 'set'],
  usage: '<model> <key> <value> --reason <text>',
  summary: "override a model's default of one parameter, for the team",
  flags: {
    reason: 'why (required): kept in the audit log',
    'dry-run': 'show the change only',
  },
  run: async (context) => {
    const modelId = operand(context, paramSetCommand, 0, 'model id')
    const key = operand(context, paramSetCommand, 1, 'parameter key')
    const text = operand(context, paramSetCommand, 2, 'value')
    const fix = `yarn studio model param set ${modelId} ${key} ${text} --reason "<why>"`
    const reason = reasonOrThrow(context, fix)
    const view = await viewOf(context.client(), modelId)
    const entry = entryOrThrow(view, key, `yarn studio model params ${modelId}`)
    const value = ModelParameters.parse(entry.parameter, text)
    if (!value.ok) throw usage(value.violation, `yarn studio model params ${modelId}`)
    return change(context, modelId, entry, value.value, reason)
  },
}

const paramClearCommand: Command = {
  path: ['model', 'param', 'clear'],
  usage: '<model> <key> --reason <text>',
  summary: "return one parameter to the model's original default",
  flags: {
    reason: 'why (required): kept in the audit log',
    'dry-run': 'show the change only',
  },
  run: async (context) => {
    const modelId = operand(context, paramClearCommand, 0, 'model id')
    const key = operand(context, paramClearCommand, 1, 'parameter key')
    const reason = reasonOrThrow(
      context,
      `yarn studio model param clear ${modelId} ${key} --reason "<why>"`,
    )
    const view = await viewOf(context.client(), modelId)
    const entry = entryOrThrow(view, key, `yarn studio model params ${modelId}`)
    if (entry.override === null) {
      return {
        lines: [
          `${modelId} ${key} has no override; its default is ${said(entry, entry.original)}.`,
        ],
        json: { modelId, key, changed: false },
      }
    }
    return change(context, modelId, entry, null, reason)
  },
}

export const modelParameterCommands: ReadonlyArray<Command> = [
  paramsCommand,
  paramSetCommand,
  paramClearCommand,
]
