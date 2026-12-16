/**
 * `model params <model> [--for app:<id>]`, `model param set <model> <key> <value> [--for team|app:<id>] --reason` and
 * `model param clear <model> <key> [--for team|app:<id>] --reason`: a model's parameters (models-and-profiles.md,
 * "Parameters"). Each shows its original default, the team's override, yours (or an app's) and the current one; set and
 * clear change one override, yours unless `--for` names the team's or an app's, checked against the schema before
 * anything is sent, and the studio audits every change.
 */

import { Codec } from '../../src/shared/kernel'
import {
  decodeModelParametersView,
  decodeOwnOverrides,
  type ModelParametersView,
  ModelParameters,
  type OwnOverrides,
  type ParameterDefault,
  type ParameterValue,
} from '../../src/shared/types/modelParameters'
import type { StudioClient } from '../client/index'
import { table } from '../output'
import { operand, textFlag, usage, type Command, type CommandContext } from '../registry'

/** Whose override a change is: yours, the team's or an app's. */
type Holder = OwnOverrides | 'team'

const HOLDER_FLAG = 'whose override: mine (the default), team, or app:<id>'

const pathOf = (modelId: string) =>
  `/api/v1/generation/models/${encodeURIComponent(modelId)}/parameters`

const viewOf = (
  client: StudioClient,
  modelId: string,
  own: OwnOverrides,
): Promise<ModelParametersView> =>
  client.getJson(
    own === 'mine' ? pathOf(modelId) : `${pathOf(modelId)}?for=${encodeURIComponent(own)}`,
    decodeModelParametersView,
  )

const said = (entry: ParameterDefault, value: ParameterValue | null): string =>
  ModelParameters.words(entry.parameter, value)

/** `--for` as given, or `mine`; a usage error for a word it takes none of. */
const holderOrThrow = (context: CommandContext, fix: string): Holder => {
  const words = textFlag(context, 'for') ?? 'mine'
  if (words === 'team') return 'team'
  const own = decodeOwnOverrides(words)
  if (own.ok) return own.value
  throw usage(`--for is mine, team or app:<id>, not ${words}`, fix)
}

/** The holder as a change line names it. */
const holderWords = (holder: Holder): string =>
  holder === 'mine' ? 'yours' : holder === 'team' ? "the team's" : holder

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

/** The override `holder` keeps of `entry`, as the view answered it. */
const heldBy = (entry: ParameterDefault, holder: Holder): ParameterValue | null =>
  holder === 'team' ? entry.team : entry.own

/** What `entry` would default to once `holder`'s override is cleared. */
const withoutHolder = (entry: ParameterDefault, holder: Holder): ParameterValue | null =>
  holder === 'team' ? (entry.own ?? entry.original) : (entry.team ?? entry.original)

/** Whose default `withoutHolder` is, in words. */
const withoutHolderWords = (entry: ParameterDefault, holder: Holder): string => {
  const other = holder === 'team' ? entry.own : entry.team
  if (other === null) return 'original'
  return holder === 'team' ? 'yours' : "the team's"
}

/** Send the override and echo the change; `--dry-run` only echoes it. */
const change = async (
  context: CommandContext,
  modelId: string,
  entry: ParameterDefault,
  holder: Holder,
  value: ParameterValue | null,
  reason: string,
) => {
  const key = entry.parameter.key
  const from = said(entry, heldBy(entry, holder) ?? withoutHolder(entry, holder))
  const to =
    value === null
      ? `${said(entry, withoutHolder(entry, holder))} (${withoutHolderWords(entry, holder)})`
      : `${said(entry, value)} (original ${said(entry, entry.original)})`
  const line = `~ ${modelId} ${key} (${holderWords(holder)}) ${from} -> ${to} · reason: ${reason}`
  if (context.args.flags['dry-run'] === true) {
    return {
      lines: [`would ${line} (dry run; nothing was sent)`],
      json: { dryRun: true, modelId, key, for: holder, value, reason },
    }
  }
  const answer = await context
    .client()
    .putJson(
      `${pathOf(modelId)}/${encodeURIComponent(key)}`,
      { value, for: holder, reason },
      Codec.unknown,
    )
  return { lines: [line], json: answer }
}

/** An override as a table shows it: its value, or `-` for none. */
const held = (entry: ParameterDefault, value: ParameterValue | null): string =>
  value === null ? '-' : said(entry, value)

/** The view a change is checked against: the caller's own, or the app's it names. */
const ownOf = (holder: Holder): OwnOverrides => (holder === 'team' ? 'mine' : holder)

const paramsCommand: Command = {
  path: ['model', 'params'],
  usage: '<model> [--for app:<id>]',
  summary: "a model's parameters: original default, the team's override, yours, current value",
  flags: { for: "app:<id> shows that app's overrides in place of yours" },
  run: async (context) => {
    const modelId = operand(context, paramsCommand, 0, 'model id')
    const holder = holderOrThrow(context, `yarn studio model params ${modelId} --for app:<id>`)
    if (holder === 'team') {
      throw usage("The team's overrides show beside yours", `yarn studio model params ${modelId}`)
    }
    const view = await viewOf(context.client(), modelId, holder)
    if (view.parameters.length === 0) {
      return { lines: [`${modelId} declares no parameters.`], json: view }
    }
    return {
      lines: table([
        ['key', 'level', 'original', 'team', view.own === 'mine' ? 'yours' : view.own, 'current'],
        ...view.parameters.map((entry) => [
          entry.parameter.key,
          entry.parameter.level,
          said(entry, entry.original),
          held(entry, entry.team),
          held(entry, entry.own),
          said(entry, entry.current),
        ]),
      ]),
      json: view,
    }
  },
}

const paramSetCommand: Command = {
  path: ['model', 'param', 'set'],
  usage: '<model> <key> <value> [--for team|app:<id>] --reason <text>',
  summary: "override a model's default of one parameter: yours, the team's or an app's",
  flags: {
    for: HOLDER_FLAG,
    reason: 'why (required): kept in the audit log',
    'dry-run': 'show the change only',
  },
  run: async (context) => {
    const modelId = operand(context, paramSetCommand, 0, 'model id')
    const key = operand(context, paramSetCommand, 1, 'parameter key')
    const text = operand(context, paramSetCommand, 2, 'value')
    const fix = `yarn studio model param set ${modelId} ${key} ${text} --reason "<why>"`
    const holder = holderOrThrow(context, fix)
    const reason = reasonOrThrow(context, fix)
    const view = await viewOf(context.client(), modelId, ownOf(holder))
    const entry = entryOrThrow(view, key, `yarn studio model params ${modelId}`)
    const value = ModelParameters.parse(entry.parameter, text)
    if (!value.ok) throw usage(value.violation, `yarn studio model params ${modelId}`)
    return change(context, modelId, entry, holder, value.value, reason)
  },
}

const paramClearCommand: Command = {
  path: ['model', 'param', 'clear'],
  usage: '<model> <key> [--for team|app:<id>] --reason <text>',
  summary: "clear one override: yours, the team's or an app's",
  flags: {
    for: HOLDER_FLAG,
    reason: 'why (required): kept in the audit log',
    'dry-run': 'show the change only',
  },
  run: async (context) => {
    const modelId = operand(context, paramClearCommand, 0, 'model id')
    const key = operand(context, paramClearCommand, 1, 'parameter key')
    const fix = `yarn studio model param clear ${modelId} ${key} --reason "<why>"`
    const holder = holderOrThrow(context, fix)
    const reason = reasonOrThrow(context, fix)
    const view = await viewOf(context.client(), modelId, ownOf(holder))
    const entry = entryOrThrow(view, key, `yarn studio model params ${modelId}`)
    if (heldBy(entry, holder) === null) {
      const whose = holder === 'mine' ? 'of yours' : `of ${holderWords(holder)}`
      return {
        lines: [
          `${modelId} ${key} has no override ${whose}; its default is ${said(entry, entry.current)}.`,
        ],
        json: { modelId, key, for: holder, changed: false },
      }
    }
    return change(context, modelId, entry, holder, null, reason)
  },
}

export const modelParameterCommands: ReadonlyArray<Command> = [
  paramsCommand,
  paramSetCommand,
  paramClearCommand,
]
