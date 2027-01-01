// The generation module's calls from the app: runs (jobs), machines (workers) and their joins.
import { callDecoded, jsonBody } from '../../../client/api'
import { Codec } from '../../../shared/kernel'
import { decodeJobsBoard } from '../../../shared/types/jobsBoard'
import type { JudgeRole } from '../../../shared/types/judgeRoles'
import {
  decodeModelParametersView,
  type ParameterValue,
} from '../../../shared/types/modelParameters'
import { decodeModelRolesView, type ModelRole } from '../../../shared/types/modelRoles'
import { decodeGlobalJobs, decodeJobCounts } from '../../../shared/types/queueDecoders'
import { decodePendingWorkers, decodeWorkerList } from '../../../shared/types/workerDecoders'
import { loadTeam } from '../../team/client/teamApi'
import { jobsQuery, type JobsSearch, viewOf } from './jobsView'

const BASE = '/generation'

const decodeAnything = Codec.unknown

const loadJobsWhere = async (query: string) => {
  const result = await callDecoded(`${BASE}/jobs/all${query}`, decodeGlobalJobs)
  if (!result.ok) throw new Error(result.error.error)
  return result.value.jobs
}

/** Every project's jobs that run or wait now, newest first. */
export const loadJobsNow = () => loadJobsWhere('?status=claimed,queued,pending')

/** What the machines ran in the last hour, and what waits. */
const loadBoard = async () => {
  const result = await callDecoded(`${BASE}/jobs/board`, decodeJobsBoard)
  if (!result.ok) throw new Error(result.error.error)
  return result.value
}

/** The jobs after the first `offset` of what Jobs' address asks for. */
export const readOlderJobs = (search: JobsSearch, offset: number) =>
  callDecoded(`${BASE}/jobs/all${jobsQuery(search, offset)}`, decodeGlobalJobs)

/** What Jobs shows at an address: the board, or the newest jobs it asks for and the whole queue counted. */
export const loadJobs = async (search: JobsSearch) => {
  if (viewOf(search) === 'machines') return { board: await loadBoard(), jobs: [], counts: [] }
  const [jobs, counts] = await Promise.all([
    loadJobsWhere(jobsQuery(search)),
    callDecoded(
      `${BASE}/jobs/counts?lent=include${search.resolved ? '&resolved=include' : ''}`,
      decodeJobCounts,
    ),
  ])
  if (!counts.ok) throw new Error(counts.error.error)
  return { board: null, jobs, counts: counts.value.counts }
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

/** What the Machines page shows, and for the owner whom a machine can belong to. */
export const loadMachinesPage = async (owner: boolean) => {
  const [{ workers, joins }, people] = await Promise.all([
    loadMachines(owner),
    owner ? loadTeam().then((team) => team.members) : [],
  ])
  return { machines: workers, joins, people }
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
  /** Says whose a machine is; null for nobody's. */
  setOwner: (workerId: string, uid: string | null) =>
    callDecoded(`${BASE}/workers/${workerId}/owner`, decodeAnything, {
      method: 'PUT',
      ...jsonBody({ uid }),
    }),
  /** Says which machine another may lend its processor to; null for none. */
  setMayLendTo: (workerId: string, mayLendTo: string | null) =>
    callDecoded(`${BASE}/workers/${workerId}/lending`, decodeAnything, {
      method: 'PUT',
      ...jsonBody({ mayLendTo }),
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

export const setRoleDefault = (role: ModelRole | JudgeRole, modelId: string) =>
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
