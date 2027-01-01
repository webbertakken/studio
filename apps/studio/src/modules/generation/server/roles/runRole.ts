/**
 * Run a role (docs/specs/015-studio/playground.md, "Running a role"): the one way the studio runs a
 * model role. It plans the run (`planRun`: the model and its route), then either queues a local job
 * for the studio workers or submits one call through the hosted gateway, which counts the spend
 * under the provider's monthly cap. Either way the picture lands under `<game>/image/<runId>`, and
 * `readRun` reads the run's state the same way for both.
 */

import type { HostedCall } from '../../../../shared/hosted/calls'
import type { HostedBox } from '../../../../shared/hosted/prompts'
import { productionRouteOf } from '../../../../shared/hosted/routes'
import { messageOf, Result } from '../../../../shared/kernel'
import { GENERATE_SIZES, type GenerateSize } from '../../../../shared/roles/generateSizes'
import { planRun, type RunPlan } from '../../../../shared/roles/planRun'
import { telemetry } from '../../../../shared/telemetry'
import {
  ModelParameters,
  type ParameterSchema,
  type ParameterValues,
} from '../../../../shared/types/modelParameters'
import type {
  ModelRole,
  ModelRoleDefaults,
  ModelRoleOverride,
} from '../../../../shared/types/modelRoles'
import type { WorkerTaskPayload } from '../../../../shared/types/worker'
import type { HostedGateway, HostedSubmitInput } from '../../../hosted/server/gateway'
import { buildRemovalTaskFor, composeInpaintPrompt, objectName } from '../editTasks'
import { RunInputs } from './runInputs'

/** What a run is given; which fields a role needs is its own (a prompt, or a picture and words). */
export type RoleRunInput = {
  readonly role: ModelRole
  readonly gameId: string
  /** The operator's own model, or null to follow the game's override, else the global default. */
  readonly modelId: string | null
  /** The run's id: its job or call id, and the name its picture lands under. */
  readonly runId: string
  /** Who asked (the actor's label), recorded on a hosted call. */
  readonly requestedBy: string
  /** `generate`: the picture's prompt. */
  readonly prompt?: string
  /** `generate`: the picture's size, `landscape` when absent; every other size runs locally only. */
  readonly size?: GenerateSize
  /** `change`: what changes; `remove`: what is removed, by name. */
  readonly instruction?: string
  /** `change` and `remove`: the picture they work on. */
  readonly picture?: {
    readonly bytes: Uint8Array
    readonly width: number
    readonly height: number
    readonly contentType: string
  }
  /** A shape's mask (white where the picture may change); absent for a whole-picture change. */
  readonly mask?: { readonly bytes: Uint8Array }
  /** A shape's bounding box, normalised; absent for a whole-picture change. */
  readonly box?: HostedBox
  readonly seed: number
  /**
   * The model's parameters for this run (models-and-profiles.md, "Parameters"), by key: checked against the local
   * model's schema and carried as its task's `options`; a hosted model takes none.
   */
  readonly parameters?: Readonly<Record<string, unknown>>
}

type RoleRun = {
  readonly runId: string
  readonly plan: RunPlan
  readonly route: 'local' | 'hosted'
  readonly status: 'queued' | 'submitted'
}

export type RoleRunResult =
  | { readonly ok: true; readonly run: RoleRun }
  | { readonly ok: false; readonly reason: string; readonly message: string }

/** A local job as the queue records it. */
export type LocalJob = {
  readonly status: string
  readonly lastError: string | null
  readonly gameId: string
  /** Who queued it (`JobMaker.stored`); null on a row that keeps none. */
  readonly maker: string | null
  /** When a machine took it (ISO); absent or null while it waits for one. */
  readonly startedAt?: string | null
}

export type RunRoleDependencies = {
  readonly roles: {
    readonly defaults: () => Promise<ModelRoleDefaults>
    readonly overrides: (gameId: string) => Promise<ModelRoleOverride[]>
  }
  readonly enqueueLocal: (input: {
    readonly jobId: string
    readonly gameId: string
    readonly model: string
    readonly prompt: string
    readonly task: WorkerTaskPayload
  }) => Promise<void>
  /** Store a local run's input where its worker can fetch it (`RunInputs.place`). */
  readonly putInput: (key: string, bytes: Uint8Array, contentType: string) => Promise<void>
  /** The hosted gateway for the caller, who becomes the maker of every call. */
  readonly gateway: {
    readonly submit: (
      input: Omit<HostedSubmitInput, 'maker'>,
    ) => ReturnType<HostedGateway['submit']>
    readonly advance: HostedGateway['advance']
  }
  readonly readLocalJob: (jobId: string) => Promise<LocalJob | null>
  /** The parameter schema of registry model `registryModelId`, or null when the registry has no such model. */
  readonly parameterSchemaOf: (registryModelId: string) => Promise<ParameterSchema | null>
  /** The studio's own origin, for the input URLs a worker fetches. */
  readonly origin: string
  readonly now: () => string
}

/** Where a run's picture lands, whoever made it. */
const runAssetName = (gameId: string, runId: string): string => `${gameId}/image/${runId}`

const need = <T>(value: T | undefined, what: string): T => {
  if (value === undefined) throw new Error(`a run of this role needs ${what}`)
  return value
}

/** The local task of a plan, with its inputs' URLs; stores the inputs it points at. */
const localTask = async (
  dependencies: RunRoleDependencies,
  input: RoleRunInput,
  registryModelId: string,
): Promise<WorkerTaskPayload> => {
  const { role } = input
  if (role === 'generate')
    return {
      kind: 'image',
      prompt: need(input.prompt, 'a prompt'),
      width: GENERATE_SIZES[input.size ?? 'landscape'].width,
      height: GENERATE_SIZES[input.size ?? 'landscape'].height,
      seed: input.seed,
      ext: 'webp',
    }
  const picture = need(input.picture, 'a picture')
  const pictureInput = RunInputs.place(dependencies.origin, input, 'picture')
  await dependencies.putInput(pictureInput.storageKey, picture.bytes, picture.contentType)
  if (role === 'change')
    return {
      kind: 'image',
      prompt: composeInpaintPrompt(need(input.instruction, 'an instruction')),
      refImageUrl: pictureInput.url,
      width: picture.width,
      height: picture.height,
      seed: input.seed,
      ext: 'webp',
    }
  const mask = need(input.mask, 'a mask')
  const maskInput = RunInputs.place(dependencies.origin, input, 'mask')
  await dependencies.putInput(maskInput.storageKey, mask.bytes, 'image/png')
  return buildRemovalTaskFor(registryModelId, {
    baseImageUrl: pictureInput.url,
    maskUrl: maskInput.url,
    object: need(input.instruction, "the object's name"),
    width: picture.width,
    height: picture.height,
    seed: input.seed,
  })
}

/** Whether a run asks for any parameter. */
const asksParameters = (input: RoleRunInput): boolean =>
  Object.keys(input.parameters ?? {}).length > 0

/**
 * The run's parameters checked against the local model's schema, or why they cannot run; null when the run asks none.
 */
const checkedParameters = async (
  dependencies: RunRoleDependencies,
  input: RoleRunInput,
  registryModelId: string,
): Promise<Result<ParameterValues | null, string>> => {
  if (!asksParameters(input)) return Result.ok(null)
  const schema = await dependencies.parameterSchemaOf(registryModelId)
  if (schema === null)
    return Result.fail(`${registryModelId} is not in the model registry, so it takes no parameters`)
  return ModelParameters.check(schema, input.parameters ?? {})
}

/** `task` with `parameters` as its `options`; a task of a kind that carries none is refused. */
const withParameters = (
  task: WorkerTaskPayload,
  parameters: ParameterValues | null,
): Result<WorkerTaskPayload, string> => {
  if (parameters === null) return Result.ok(task)
  if (task.kind !== 'image') return Result.fail(`a ${task.kind} task takes no parameters`)
  return Result.ok({ ...task, options: ModelParameters.options(parameters) })
}

/**
 * A removal's words for a provider (hosted-models.md, "Requests"): "remove the <object>", whether
 * the name came with its article ("the red bicycle") or not ("tree").
 */
export const removalInstruction = (name: string): string => `remove the ${objectName(name)}`

/**
 * Why a hosted model cannot take the run: it renders 4:3 only, and it removes by name; null when
 * it can.
 */
function hostedRefusal(
  input: RoleRunInput,
  modelId: string,
): { readonly reason: 'size' | 'unnamed' | 'parameters'; readonly result: RoleRunResult } | null {
  if (asksParameters(input)) {
    return {
      reason: 'parameters',
      result: {
        ok: false,
        reason: 'invalid-request',
        message: `${modelId} runs hosted and takes no parameters: pick a model the team runs to set them`,
      },
    }
  }
  if (input.role === 'generate' && (input.size ?? 'landscape') !== 'landscape') {
    return {
      reason: 'size',
      result: {
        ok: false,
        reason: 'invalid-request',
        message: `${modelId} renders 4:3 only: a ${input.size} picture needs a local model`,
      },
    }
  }
  // A hosted removal is told what to remove by name; an unnamed one could only guess.
  if (input.role === 'remove' && !input.instruction?.trim()) {
    return {
      reason: 'unnamed',
      result: {
        ok: false,
        reason: 'invalid-request',
        message: `${modelId} removes by name: name what the shape holds first`,
      },
    }
  }
  return null
}

/** What the hosted gateway is asked: the mode, the box, the removal's words or the prompt, the seed. */
function hostedRequestOf(input: RoleRunInput, mode: RunPlan['mode']) {
  return {
    mode,
    box: input.box ?? null,
    instruction:
      input.role === 'remove'
        ? removalInstruction(need(input.instruction, "the object's name"))
        : (input.instruction ?? null),
    prompt: input.prompt ?? null,
    seed: input.seed,
  }
}

/** Run a role: plan it, then queue it locally or submit it through the hosted gateway. */
export const runRole = async (
  dependencies: RunRoleDependencies,
  input: RoleRunInput,
): Promise<RoleRunResult> => {
  const [defaults, overrides] = await Promise.all([
    dependencies.roles.defaults(),
    dependencies.roles.overrides(input.gameId),
  ])
  const planned = planRun(
    { role: input.role, gameId: input.gameId, modelId: input.modelId, at: dependencies.now() },
    defaults,
    overrides,
  )
  const fields = { role: input.role, gameId: input.gameId, runId: input.runId }
  if (!planned.ok) {
    telemetry.trace('roles', 'run refused before running', {
      ...fields,
      reason: planned.reason,
    })
    return planned
  }
  const { plan } = planned
  const route = productionRouteOf(plan.modelId)
  try {
    if (route?.kind === 'local') {
      const parameters = await checkedParameters(dependencies, input, route.registryModelId)
      const task = parameters.ok
        ? withParameters(
            await localTask(dependencies, input, route.registryModelId),
            parameters.value,
          )
        : parameters
      if (!task.ok) {
        telemetry.trace('roles', 'run refused before running', {
          ...fields,
          reason: 'parameters',
          error: task.violation,
        })
        return { ok: false, reason: 'invalid-request', message: task.violation }
      }
      await dependencies.enqueueLocal({
        jobId: input.runId,
        gameId: input.gameId,
        model: route.registryModelId,
        prompt: task.value.kind === 'image' ? task.value.prompt : '',
        task: task.value,
      })
      telemetry.trace('roles', 'run queued on the workers', {
        ...fields,
        model: plan.modelId,
      })
      return { ok: true, run: { runId: input.runId, plan, route: 'local', status: 'queued' } }
    }
    const refusal = hostedRefusal(input, plan.modelId)
    if (refusal !== null) {
      if (refusal.reason !== 'unnamed') {
        telemetry.trace('roles', 'run refused before running', {
          ...fields,
          reason: refusal.reason,
        })
      }
      return refusal.result
    }
    const submitted = await dependencies.gateway.submit({
      id: input.runId,
      modelId: plan.modelId,
      mode: plan.mode,
      gameId: input.gameId,
      requestedBy: input.requestedBy,
      assetName: runAssetName(input.gameId, input.runId),
      request: hostedRequestOf(input, plan.mode),
      pictures: { image: input.picture?.bytes ?? null, mask: input.mask?.bytes ?? null },
    })
    if (!submitted.ok) {
      telemetry.degraded('roles', 'hosted run not submitted', {
        ...fields,
        model: plan.modelId,
        reason: submitted.reason,
      })
      return { ok: false, reason: submitted.reason, message: submitted.message }
    }
    telemetry.trace('roles', 'run submitted to its provider', {
      ...fields,
      model: plan.modelId,
    })
    return { ok: true, run: { runId: input.runId, plan, route: 'hosted', status: 'submitted' } }
  } catch (error) {
    const message = messageOf(error)
    telemetry.degraded('roles', 'run could not start', { ...fields, error: message })
    return { ok: false, reason: 'invalid-request', message }
  }
}

export type RunState = {
  readonly status: 'queued' | 'running' | 'done' | 'failed'
  readonly error: string | null
  readonly assetName: string | null
  /** When a team machine took a run (ISO), while it runs there. */
  readonly startedAt: string | null
}

const fromCall = (call: HostedCall): RunState => ({
  status: call.status === 'succeeded' ? 'done' : call.status === 'submitted' ? 'running' : 'failed',
  error:
    call.status === 'succeeded' || call.status === 'submitted' ? null : (call.error ?? call.reason),
  assetName: call.assetName,
  startedAt: null,
})

/** How a run reads that was never started, and one that is not the caller's to read. */
export const unknownRun = (route: 'local' | 'hosted'): RunState => ({
  status: 'failed',
  error: route === 'hosted' ? 'the call is unknown' : 'the job is unknown',
  assetName: null,
  startedAt: null,
})

/** A run's state, read from its local job or advanced from its hosted call. */
export const readRun = async (
  dependencies: Pick<RunRoleDependencies, 'readLocalJob' | 'gateway'>,
  run: { readonly runId: string; readonly route: 'local' | 'hosted' },
): Promise<RunState> => {
  if (run.route === 'hosted') {
    const call = await dependencies.gateway.advance(run.runId)
    return call ? fromCall(call) : unknownRun(run.route)
  }
  const job = await dependencies.readLocalJob(run.runId)
  if (!job) return unknownRun(run.route)
  const status =
    job.status === 'done'
      ? 'done'
      : job.status === 'failed'
        ? 'failed'
        : job.status === 'running' || job.status === 'claimed'
          ? 'running'
          : 'queued'
  return {
    status,
    error: status === 'failed' ? (job.lastError ?? 'the worker failed') : null,
    assetName: runAssetName(job.gameId, run.runId),
    startedAt: status === 'running' ? (job.startedAt ?? null) : null,
  }
}
