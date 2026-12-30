/**
 * Model roles (docs/specs/015-studio/model-benchmark.md, "Model selection"): which model removes,
 * changes or generates, as a global default per role and an optional override per game, resolved
 * by one rule. Shared by the worker routes, the studio pages and the `yarn studio` CLI.
 */
import { Codec, isPlainObject, type Decoder, memberOf } from '../kernel'
import type { BenchMode } from './bench'
import { isBenchId } from './benchParsers'
import type { JudgeRole } from './judgeRoles'

export const MODEL_ROLES = ['remove', 'change', 'generate'] as const
export type ModelRole = (typeof MODEL_ROLES)[number]

const MODE_OF_ROLE: Readonly<Record<ModelRole, BenchMode>> = {
  remove: 'removal',
  change: 'edit',
  generate: 'generate',
}

/** The bench mode a role is chosen from. */
export const modeOfRole = (role: ModelRole): BenchMode => MODE_OF_ROLE[role]

/** The role a bench mode chooses for: removal → remove, edit → change, generate → generate. */
export const roleOfBenchMode = (mode: BenchMode): ModelRole =>
  MODEL_ROLES.find((role) => MODE_OF_ROLE[role] === mode) ?? 'remove'

/** The global default of each role; null when none is chosen. */
export type ModelRoleDefaults = Readonly<Record<ModelRole, string | null>>

/** One game's own model for one role. */
export type ModelRoleOverride = {
  readonly gameId: string
  readonly role: ModelRole
  readonly modelId: string
}

export type ResolvedModelRole = {
  readonly modelId: string
  readonly source: 'override' | 'global'
} | null

/** The one rule: the game's override, else the global default, else none. */
export const resolveModelRole = (
  role: ModelRole,
  gameId: string,
  defaults: ModelRoleDefaults,
  overrides: ReadonlyArray<ModelRoleOverride>,
): ResolvedModelRole => {
  const override = overrides.find((entry) => entry.gameId === gameId && entry.role === role)
  if (override) return { modelId: override.modelId, source: 'override' }
  const fallback = defaults[role]
  return fallback === null ? null : { modelId: fallback, source: 'global' }
}

type EligibilityRefusal = 'unknownModel' | 'wrongMode'

export type Eligibility =
  | { readonly ok: true }
  | { readonly ok: false; readonly code: EligibilityRefusal; readonly message: string }

/**
 * Whether a model may be a role's default or override: the studio runs it (a local or hosted route)
 * in the role's mode. A research-only model has no route, so it is never chosen.
 */
export const eligibilityFor = (
  role: ModelRole,
  modelId: string,
  modes: ReadonlyArray<BenchMode> | null,
): Eligibility => {
  if (modes === null) {
    return {
      ok: false,
      code: 'unknownModel',
      message: `${modelId} isn't registered to run in the studio yet`,
    }
  }
  const mode = modeOfRole(role)
  if (!modes.includes(mode))
    return { ok: false, code: 'wrongMode', message: `${modelId} does not take ${mode}` }
  return { ok: true }
}

/** A role's global default with when it was last set and by whom. */
export type ModelRoleDefaultRecord = {
  readonly modelId: string
  readonly since: string
  readonly by: string
}

/** Everything the studio holds on model roles, with each default's record. */
export type ModelRolesView = {
  readonly defaults: ModelRoleDefaults
  readonly overrides: ReadonlyArray<ModelRoleOverride>
  readonly records: Readonly<Record<ModelRole, ModelRoleDefaultRecord | null>>
  /** Who hears sounds and who hears songs (audio-judges.md). */
  readonly judges: Readonly<Record<JudgeRole, ModelRoleDefaultRecord | null>>
}

/** What a role's run on a project would be, planned before it runs: its model, route and price, or why not. */
export type RolePlanView =
  | {
      readonly ok: true
      readonly modelId: string
      readonly route: 'local' | 'hosted'
      readonly provider: string | null
      readonly estimateUsd: number
    }
  | { readonly ok: false; readonly message: string }

/** One project's roles: its override (null: "Global default") and what the resolver chooses. */
export type ProjectModelRolesView = {
  readonly projectId: string
  readonly roles: Readonly<
    Record<
      ModelRole,
      {
        readonly override: string | null
        readonly resolved: ResolvedModelRole
        readonly plan: RolePlanView
      }
    >
  >
}

/** Longest reason kept with a change, in characters. */
const MAX_REASON = 500

export const parseModelRole = (value: unknown): ModelRole | null => memberOf(MODEL_ROLES, value)

/** Each role's value, built by `build`. */
export const perModelRole = <T>(build: (role: ModelRole) => T): Record<ModelRole, T> => ({
  remove: build('remove'),
  change: build('change'),
  generate: build('generate'),
})

export type RoleChoice = { readonly modelId: string | null; readonly reason: string | null }

/** A role choice: a model id, or null for "Global default" (overrides only), and a reason. */
export const parseRoleChoice = (
  value: unknown,
):
  | { readonly ok: true; readonly value: RoleChoice }
  | { readonly ok: false; readonly error: string } => {
  if (!isPlainObject(value)) return { ok: false, error: 'body must be an object' }
  const { modelId, reason } = value
  if (modelId !== null && !isBenchId(modelId)) {
    return { ok: false, error: 'modelId must be a model id, or null for the global default' }
  }
  if (reason !== undefined && reason !== null && typeof reason !== 'string') {
    return { ok: false, error: 'reason must be text' }
  }
  if (typeof reason === 'string' && reason.length > MAX_REASON) {
    return { ok: false, error: 'reason is too long' }
  }
  const trimmed = typeof reason === 'string' ? reason.trim() : ''
  return { ok: true, value: { modelId, reason: trimmed === '' ? null : trimmed } }
}

const roleModelId = Codec.nullable(Codec.string)

const defaultRecord = Codec.nullable(
  Codec.object({ modelId: Codec.string, since: Codec.string, by: Codec.string }),
)

/** `GET /model-roles`: the global defaults with their records, and every game's override. */
export const decodeModelRolesView: Decoder<ModelRolesView> = Codec.object({
  defaults: Codec.object({ remove: roleModelId, change: roleModelId, generate: roleModelId }),
  overrides: Codec.array(
    Codec.object({ gameId: Codec.string, role: Codec.oneOf(MODEL_ROLES), modelId: Codec.string }),
  ),
  records: Codec.object({ remove: defaultRecord, change: defaultRecord, generate: defaultRecord }),
  judges: Codec.object({ judge_sound: defaultRecord, judge_music: defaultRecord }),
})

const decodeRolePlan: Decoder<RolePlanView> = Codec.union(
  Codec.object({
    ok: Codec.literal(true),
    modelId: Codec.string,
    route: Codec.oneOf(['local', 'hosted'] as const),
    provider: Codec.nullable(Codec.string),
    estimateUsd: Codec.number,
  }),
  Codec.object({ ok: Codec.literal(false), message: Codec.string }),
)

const gameRole = Codec.object({
  override: roleModelId,
  resolved: Codec.nullable(
    Codec.object({ modelId: Codec.string, source: Codec.oneOf(['override', 'global']) }),
  ),
  plan: decodeRolePlan,
})

/** One project's roles: each role's override and what the resolver chooses. */
export const decodeProjectModelRolesView: Decoder<ProjectModelRolesView> = Codec.object({
  projectId: Codec.string,
  roles: Codec.object({ remove: gameRole, change: gameRole, generate: gameRole }),
})
