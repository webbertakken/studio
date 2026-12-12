/**
 * Planning a run of a model role (docs/specs/015-studio/playground.md, "Running a role"): which
 * model runs it, where (a local route on the studio workers or a hosted route through the gateway)
 * and what it costs, decided before anything runs. Shared by the Worker, which runs the plan, and the
 * studio pages, which show it (the model and its price) before the operator presses the button.
 */

import { listedPriceUsd } from '../hosted/prices'
import type { HostedProvider } from '../hosted/providers'
import { notRunnableMessage, productionRouteOf } from '../hosted/routes'
import type { FtdBenchMode } from '../types/ftdBench'
import {
  modeOfRole,
  resolveModelRole,
  type ModelRole,
  type ModelRoleDefaults,
  type ModelRoleOverride,
} from '../types/modelRoles'

export type RunRequest = {
  readonly role: ModelRole
  readonly gameId: string
  /** The operator's own choice of model, or null to follow the game's override or the default. */
  readonly modelId: string | null
  /** When the run is planned: the listed price of that day applies. */
  readonly at: string
}

export type RunPlan = {
  readonly role: ModelRole
  readonly mode: FtdBenchMode
  readonly modelId: string
  readonly source: 'chosen' | 'override' | 'global'
  readonly route: 'local' | 'hosted'
  /** The provider of a hosted route; null for a local one. */
  readonly provider: HostedProvider | null
  /** The listed price of the call in US dollars; 0 for a local route. */
  readonly estimateUsd: number
}

type PlanRefusal = 'no-model' | 'no-route' | 'wrong-mode'

export type PlanResult =
  | { readonly ok: true; readonly plan: RunPlan }
  | { readonly ok: false; readonly reason: PlanRefusal; readonly message: string }

const VERB: Readonly<Record<FtdBenchMode, string>> = {
  removal: 'remove',
  edit: 'change',
  generate: 'generate',
}

export const planRun = (
  request: RunRequest,
  defaults: ModelRoleDefaults,
  overrides: ReadonlyArray<ModelRoleOverride>,
): PlanResult => {
  const mode = modeOfRole(request.role)
  const resolved =
    request.modelId !== null
      ? { modelId: request.modelId, source: 'chosen' as const }
      : resolveModelRole(request.role, request.gameId, defaults, overrides)
  if (resolved === null)
    return { ok: false, reason: 'no-model', message: `No model is chosen to ${VERB[mode]}` }
  const route = productionRouteOf(resolved.modelId)
  if (route === null)
    return {
      ok: false,
      reason: 'no-route',
      message: notRunnableMessage(resolved.modelId),
    }
  if (!route.modes.includes(mode))
    return {
      ok: false,
      reason: 'wrong-mode',
      message: `${resolved.modelId} cannot ${VERB[mode]}`,
    }
  return {
    ok: true,
    plan: {
      role: request.role,
      mode,
      modelId: resolved.modelId,
      source: resolved.source,
      route: route.kind,
      provider: route.kind === 'hosted' ? route.provider : null,
      estimateUsd: route.kind === 'hosted' ? listedPriceUsd(resolved.modelId, mode, request.at) : 0,
    },
  }
}

const CHANGE = /^change\b/
const REMOVE = /^(remove|delete)\b/

/**
 * The role an edit prompt asks for, from its first word (Edit image): "change…" changes the shape,
 * "remove…" or "delete…" removes it; anything else names no role. Case and leading spaces are
 * ignored; "changed" is not "change".
 */
export const roleOfPrompt = (prompt: string): Extract<ModelRole, 'change' | 'remove'> | null => {
  const text = prompt.trimStart().toLowerCase()
  if (CHANGE.test(text)) return 'change'
  if (REMOVE.test(text)) return 'remove'
  return null
}

/** A run's price as the studio shows it: "$0.024", or "free" for a local run. */
export const priceText = (usd: number): string =>
  usd === 0 ? 'free' : `$${usd.toFixed(usd < 0.01 ? 4 : 3)}`
