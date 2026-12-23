// The generation module's calls from the app: runs (jobs), machines (workers) and their joins.
import { callDecoded, jsonBody } from '../../../client/api'
import { Codec } from '../../../shared/kernel'
import {
  decodeModelParametersView,
  type ParameterValue,
} from '../../../shared/types/modelParameters'
import { decodeModelRolesView, type ModelRole } from '../../../shared/types/modelRoles'
import { decodeGlobalJobs } from '../../../shared/types/queueDecoders'
import { decodePendingWorkers, decodeWorkerList } from '../../../shared/types/workerDecoders'

const BASE = '/generation'

const decodeAnything = Codec.unknown

type Changed = { readonly id: string; readonly updatedAt: string | null }

/** Two lists of runs as one, newest change first, each run once; a run never changed goes last. */
export const newestFirst = <Job extends Changed>(
  open: ReadonlyArray<Job>,
  resolved: ReadonlyArray<Job>,
): ReadonlyArray<Job> => {
  const byId = new Map([...open, ...resolved].map((job) => [job.id, job]))
  return [...byId.values()].toSorted((a, b) => (b.updatedAt ?? '').localeCompare(a.updatedAt ?? ''))
}

const loadJobsWhere = async (query: string) => {
  const result = await callDecoded(`${BASE}/jobs/all${query}`, decodeGlobalJobs)
  if (!result.ok) throw new Error(result.error.error)
  return result.value.jobs
}

/**
 * Every project's newest runs; with `withResolved`, the newest resolved failures among them too, read on their own
 * since they are older than the newest runs as a rule.
 */
export const loadJobs = async (withResolved = false) => {
  if (!withResolved) return loadJobsWhere('')
  const [open, resolved] = await Promise.all([loadJobsWhere(''), loadJobsWhere('?resolved=only')])
  return newestFirst(open, resolved)
}

export const loadMachines = async (owner: boolean) => {
  const [workers, pending] = await Promise.all([
    callDecoded(`${BASE}/workers`, decodeWorkerList),
    owner
      ? callDecoded(`${BASE}/workers/pending`, decodePendingWorkers)
      : Promise.resolve({ ok: true as const, value: { pending: [] } }),
  ])
  if (!workers.ok) throw new Error(workers.error.error)
  if (!pending.ok) throw new Error(pending.error.error)
  return {
    workers: workers.value.workers,
    joins: pending.value.pending.filter((join) => join.status === 'pending'),
  }
}

export const generationApi = {
  retry: (jobId: string) =>
    callDecoded(`${BASE}/jobs/${jobId}/retry`, decodeAnything, { method: 'POST' }),
  cancel: (jobId: string) =>
    callDecoded(`${BASE}/jobs/${jobId}/cancel`, decodeAnything, { method: 'POST' }),
  approveJoin: (joinId: string) =>
    callDecoded(`${BASE}/workers/pending/${joinId}/approve`, decodeAnything, { method: 'POST' }),
  rejectJoin: (joinId: string, reason: string) =>
    callDecoded(`${BASE}/workers/pending/${joinId}/reject`, decodeAnything, {
      method: 'POST',
      ...jsonBody({ reason }),
    }),
  setPaused: (workerId: string, paused: boolean, reason: string) =>
    callDecoded(`${BASE}/workers/${workerId}`, decodeAnything, {
      method: 'PATCH',
      ...jsonBody(reason === '' ? { paused } : { paused, reason }),
    }),
  remove: (workerId: string) =>
    callDecoded(`${BASE}/workers/${workerId}`, decodeAnything, { method: 'DELETE' }),
} as const

export type GenerationApi = typeof generationApi

export const loadModelRoles = async () => {
  const result = await callDecoded(`${BASE}/model-roles`, decodeModelRolesView)
  if (!result.ok) throw new Error(result.error.error)
  return result.value
}

export const setRoleDefault = (role: ModelRole, modelId: string) =>
  callDecoded(`${BASE}/model-roles/defaults/${role}`, decodeAnything, {
    method: 'PUT',
    ...jsonBody({ modelId }),
  })

/** A registry model's parameters with their defaults (models-and-profiles.md, "Parameters"). */
export const loadModelParameters = (registryModelId: string) =>
  callDecoded(
    `${BASE}/models/${encodeURIComponent(registryModelId)}/parameters`,
    decodeModelParametersView,
  )

/**
 * Keep `value` as a model's default of parameter `key` for `holder` (`mine`: the member's own, or `team`); null clears
 * theirs.
 */
export const setParameterDefault = (
  registryModelId: string,
  key: string,
  value: ParameterValue | null,
  holder: 'mine' | 'team',
) =>
  callDecoded(
    `${BASE}/models/${encodeURIComponent(registryModelId)}/parameters/${encodeURIComponent(key)}`,
    decodeAnything,
    { method: 'PUT', ...jsonBody({ value, for: holder }) },
  )
