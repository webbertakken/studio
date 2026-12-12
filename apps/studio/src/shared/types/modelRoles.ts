/**
 * Model roles (docs/specs/015-studio/model-benchmark.md, "Model selection"): which model removes,
 * changes or generates, as a global default per role and an optional override per game, resolved
 * by one rule. Shared by the worker routes, the studio pages and the `yarn studio` CLI.
 */
import { Codec, isPlainObject, type Decoder, memberOf } from '../kernel'
import type { FtdBenchMode, FtdBenchModel } from './ftdBench'
import { isBenchId } from './ftdBenchParsers'

export const MODEL_ROLES = ['remove', 'change', 'generate'] as const
export type ModelRole = (typeof MODEL_ROLES)[number]

const MODE_OF_ROLE: Readonly<Record<ModelRole, FtdBenchMode>> = {
  remove: 'removal',
  change: 'edit',
  generate: 'generate',
}

/** The bench mode a role is chosen from. */
export const modeOfRole = (role: ModelRole): FtdBenchMode => MODE_OF_ROLE[role]

/** The role a bench mode chooses for: removal → remove, edit → change, generate → generate. */
export const roleOfBenchMode = (mode: FtdBenchMode): ModelRole =>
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

type EligibilityRefusal = 'unknownModel' | 'researchOnly' | 'wrongMode'

export type Eligibility =
  | { readonly ok: true }
  | { readonly ok: false; readonly code: EligibilityRefusal; readonly message: string }

/** Whether a bench model may be a role's default or override: production use, and the role's mode. */
export const eligibilityFor = (role: ModelRole, model: FtdBenchModel | undefined): Eligibility => {
  if (model === undefined) {
    return { ok: false, code: 'unknownModel', message: 'No such model in the benchmark' }
  }
  if (model.usage === 'research-only') {
    return {
      ok: false,
      code: 'researchOnly',
      message: `${model.label} is research-only: it can be compared, never chosen`,
    }
  }
  const mode = modeOfRole(role)
  if (!model.modes.includes(mode)) {
    return { ok: false, code: 'wrongMode', message: `${model.label} does not take ${mode}` }
  }
  return { ok: true }
}

/** Everything the studio holds on model roles. */
export type ModelRolesView = {
  readonly defaults: ModelRoleDefaults
  readonly overrides: ReadonlyArray<ModelRoleOverride>
}

/** One game's roles: its override (null: "Global default") and what the resolver chooses. */
export type GameModelRolesView = {
  readonly gameId: string
  readonly roles: Readonly<
    Record<ModelRole, { readonly override: string | null; readonly resolved: ResolvedModelRole }>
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

/** `GET /model-roles`: the global defaults and every game's override. */
export const decodeModelRolesView: Decoder<ModelRolesView> = Codec.object({
  defaults: Codec.object({ remove: roleModelId, change: roleModelId, generate: roleModelId }),
  overrides: Codec.array(
    Codec.object({ gameId: Codec.string, role: Codec.oneOf(MODEL_ROLES), modelId: Codec.string }),
  ),
})

const gameRole = Codec.object({
  override: roleModelId,
  resolved: Codec.nullable(
    Codec.object({ modelId: Codec.string, source: Codec.oneOf(['override', 'global']) }),
  ),
})

/** One game's roles: each role's override and what the resolver chooses. */
export const decodeGameModelRolesView: Decoder<GameModelRolesView> = Codec.object({
  gameId: Codec.string,
  roles: Codec.object({ remove: gameRole, change: gameRole, generate: gameRole }),
})
