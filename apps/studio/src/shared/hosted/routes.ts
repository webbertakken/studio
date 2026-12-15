/**
 * The production route registry (docs/specs/015-studio/hosted-models.md, "Production routes"): how
 * the studio runs a bench model in production, a local registry model the studio workers run or a
 * hosted endpoint the Worker calls. A bench model without a route can be benchmarked, never chosen.
 * Routes live beside their request shapes (`requests.ts`): a route nothing can build a request for
 * is not a route.
 */

import type { BenchMode } from '../types/bench'
import type { HostedProvider } from './providers'

/** How a hosted route is asked: the benchmark's request kinds. */
type HostedRequestShape = 'instruction' | 'boxRows' | 'maskedFill' | 'maskedErase'

export type LocalRoute = {
  readonly kind: 'local'
  /** The `studioModels` id the studio workers run. */
  readonly registryModelId: string
  readonly modes: ReadonlyArray<BenchMode>
}

export type HostedRoute = {
  readonly kind: 'hosted'
  readonly provider: HostedProvider
  /** A BFL path under `/v1`, or a Replicate official model `owner/name`. */
  readonly endpoint: string
  readonly shape: HostedRequestShape
  readonly modes: ReadonlyArray<BenchMode>
}

export type ProductionRoute = LocalRoute | HostedRoute

const REMOVAL: BenchMode[] = ['removal']
const EDIT: BenchMode[] = ['edit']
const GENERATE: BenchMode[] = ['generate']
const DIFFERENCES: BenchMode[] = ['removal', 'edit']
const ALL: BenchMode[] = ['removal', 'edit', 'generate']
const REMOVAL_AND_GENERATE: BenchMode[] = ['removal', 'generate']

const local = (registryModelId: string, modes: BenchMode[]): LocalRoute => ({
  kind: 'local',
  registryModelId,
  modes,
})

const bfl = (endpoint: string, shape: HostedRequestShape, modes: BenchMode[]): HostedRoute => ({
  kind: 'hosted',
  provider: 'bfl',
  endpoint,
  shape,
  modes,
})

const replicate = (model: string, modes: BenchMode[]): HostedRoute => ({
  kind: 'hosted',
  provider: 'replicate',
  endpoint: model,
  shape: 'instruction',
  modes,
})

/** Keyed by bench model id (the runner's catalogue ids). */
export const PRODUCTION_ROUTES: Readonly<Record<string, ProductionRoute>> = {
  lama: local('lama-removal', REMOVAL),
  'flux2-klein-4b': local('flux2-klein-4b-removal', DIFFERENCES),
  'qwen-image-edit-2509': local('qwen-image-edit', EDIT),
  'qwen-image-edit-2511': local('qwen-image-edit-2511', DIFFERENCES),
  'qwen-image-edit-2511-lightning': local('qwen-image-edit-2511-lightning', EDIT),
  'ideogram-4.6-dev': local('ideogram-4.6-dev', DIFFERENCES),
  'z-image-turbo': local('z-image-turbo-q4_k_m.gguf', GENERATE),
  'qwen-image-2512': local('qwen-image-2512', GENERATE),
  'flux-3': bfl('flux-3-image', 'boxRows', ALL),
  'flux2-klein-9b': bfl('flux-2-klein-9b', 'instruction', ALL),
  'flux2-klein-4b-api': bfl('flux-2-klein-4b', 'instruction', ALL),
  'flux-kontext-pro': bfl('flux-kontext-pro', 'instruction', ALL),
  'flux-fill-pro': bfl('flux-pro-1.0-fill', 'maskedFill', DIFFERENCES),
  'flux-erase': bfl('flux-tools/erase-v1', 'maskedErase', REMOVAL),
  'gemini-nano-banana-2-1': replicate('google/nano-banana-2.1', ALL),
  'gemini-nano-banana-3': replicate('google/nano-banana-3', ALL),
  'qwen-image-edit-2511-replicate': replicate('qwen/qwen-image-edit-2511', DIFFERENCES),
  'gpt-image-2-5-flare': replicate('openai/gpt-image-2.5-flare', REMOVAL_AND_GENERATE),
}

/**
 * What a model without a route lacks, in words: it is not registered to run in the studio (a local
 * model is as much production as a hosted one; only the registration is missing).
 */
export const notRunnableMessage = (modelId: string): string =>
  `${modelId} isn't registered to run in the studio yet`

/** Whether the studio can run a model in a mode: a local or hosted route that takes it. */
export const runnableIn = (modelId: string, mode: BenchMode): boolean =>
  productionRouteOf(modelId)?.modes.includes(mode) ?? false

/** The route of a bench model, or null when the studio cannot run it in production. */
export const productionRouteOf = (modelId: string): ProductionRoute | null =>
  Object.hasOwn(PRODUCTION_ROUTES, modelId) ? (PRODUCTION_ROUTES[modelId] ?? null) : null

/** The hosted route of a bench model for a mode, or null. */
export const hostedRouteOf = (modelId: string, mode: BenchMode): HostedRoute | null => {
  const route = productionRouteOf(modelId)
  return route?.kind === 'hosted' && route.modes.includes(mode) ? route : null
}

/** Whether a route needs the selection's mask (white where the picture may change). */
export const needsMask = (route: HostedRoute): boolean =>
  route.shape === 'maskedFill' || route.shape === 'maskedErase'

/** The registry model a bench model runs on the team's machines, or null when it runs hosted or not at all. */
export const localModelOf = (modelId: string | null): string | null => {
  const route = modelId === null ? null : productionRouteOf(modelId)
  return route?.kind === 'local' ? route.registryModelId : null
}
