/**
 * `defaults get [--project <id>]` and `defaults set <role> <model|global> [--project <id>] --reason`:
 * the model roles (docs/specs/015-studio/model-benchmark.md, "Model selection"). Without `--project`
 * they read and set the global default of each role; with it, that project's override, where
 * `global` clears the override so the project follows the global default.
 */

import { Codec } from '../../src/shared/kernel'
import { JUDGE_ROLES, type JudgeRole, parseJudgeRole } from '../../src/shared/types/judgeRoles'
import {
  decodeProjectModelRolesView,
  decodeModelRolesView,
  MODEL_ROLES,
  parseModelRole,
  type ModelRole,
} from '../../src/shared/types/modelRoles'
import { table } from '../output'
import { operand, textFlag, usage, type Command } from '../registry'

const API = '/api/v1/generation/model-roles'

/** Clears a project's override: the project follows the global default. */
const GLOBAL_WORD = 'global'

/** Every role a default is chosen for; a project overrides those of pictures alone. */
const ROLES = [...MODEL_ROLES, ...JUDGE_ROLES]

const roleOrThrow = (word: string): ModelRole | JudgeRole => {
  const role = parseModelRole(word) ?? parseJudgeRole(word)
  if (role === null) {
    throw usage(
      `Unknown role ${word}; roles are ${ROLES.join(', ')}`,
      'yarn studio defaults set change flux-3 --reason "<why>"',
    )
  }
  return role
}

const defaultsGetCommand: Command = {
  path: ['defaults', 'get'],
  usage: '[--project <id>]',
  summary: "each role's model, global or a project's",
  flags: {
    project: "show one project's roles: its override (or Global default) and the model used",
  },
  run: async (context) => {
    const client = context.client()
    const project = textFlag(context, 'project')
    if (project === null) {
      const view = await client.getJson(API, decodeModelRolesView)
      return {
        lines: [
          ...table([
            ['role', 'global default'],
            ...MODEL_ROLES.map((role) => [role, view.defaults[role] ?? '-']),
            ...JUDGE_ROLES.map((role) => [role, view.judges[role]?.modelId ?? '-']),
          ]),
          view.overrides.length === 0
            ? 'No project overrides.'
            : `Overrides: ${view.overrides.map((entry) => `${entry.gameId} ${entry.role} ${entry.modelId}`).join('; ')}`,
        ],
        json: view,
      }
    }
    const view = await client.getJson(
      `${API}/projects/${encodeURIComponent(project)}`,
      decodeProjectModelRolesView,
    )
    return {
      lines: [
        `${view.projectId}:`,
        ...table([
          ['role', 'setting', 'uses'],
          ...MODEL_ROLES.map((role) => {
            const entry = view.roles[role]
            return [
              role,
              entry.override ?? 'Global default',
              entry.resolved
                ? `${entry.resolved.modelId} (${entry.resolved.source === 'override' ? 'override' : 'global'})`
                : 'No model chosen',
            ]
          }),
        ]),
      ],
      json: view,
    }
  },
}

const defaultsSetCommand: Command = {
  path: ['defaults', 'set'],
  usage: '<role> <model|global> [--project <id>] --reason <text>',
  summary: "set a global default or a project's override",
  flags: {
    project: "set this project's override instead of the global default (global clears it)",
    reason: 'why (required): kept in the audit log',
    'dry-run': 'show the change only',
  },
  run: async (context) => {
    const role = roleOrThrow(operand(context, defaultsSetCommand, 0, 'role'))
    const choice = operand(context, defaultsSetCommand, 1, 'model id or global')
    const project = textFlag(context, 'project')
    const reason = textFlag(context, 'reason')
    if (reason === null) {
      throw usage(
        'A reason is required to change which model a role uses',
        `yarn studio defaults set ${role} ${choice}${project ? ` --project ${project}` : ''} --reason "<why>"`,
      )
    }
    if (choice === GLOBAL_WORD && project === null) {
      throw usage(
        'Only a project override can go back to the global default',
        `yarn studio defaults set ${role} global --project <project> --reason "<why>"`,
      )
    }
    if (project !== null && parseJudgeRole(role) !== null) {
      throw usage(
        'A judge is chosen for the whole studio, never for one project',
        `yarn studio defaults set ${role} ${choice} --reason "<why>"`,
      )
    }
    const modelId = choice === GLOBAL_WORD ? null : choice
    const scope = project === null ? `global ${role}` : `${project} ${role}`
    const change = `~ ${scope} -> ${modelId ?? 'Global default'} · reason: ${reason}`
    if (context.args.flags['dry-run'] === true) {
      return {
        lines: [`would ${change} (dry run; nothing was sent)`],
        json: { dryRun: true, role, project, modelId, reason },
      }
    }
    const client = context.client()
    const path =
      project === null
        ? `${API}/defaults/${role}`
        : `${API}/projects/${encodeURIComponent(project)}/${role}`
    const answer = await client.putJson(path, { modelId, reason }, Codec.unknown)
    return { lines: [change], json: answer }
  },
}

export const defaultsCommands: ReadonlyArray<Command> = [defaultsGetCommand, defaultsSetCommand]
