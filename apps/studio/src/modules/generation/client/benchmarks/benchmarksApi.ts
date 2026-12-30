// The benchmark of the judges as the app reads it (audio-judges.md, Benchmark).
import { type ApiResult, callApi } from '../../../../client/api'
import { API_V1 } from '../../../../shared/apiPaths'
import {
  benchCases,
  type BenchCases,
  benchmarkView,
} from '../../../../shared/listening/judgeBenchmark'
import type { JudgeSubject } from '../../../../shared/types/audioJudge'
import { loadModelRoles, setRoleDefault } from '../generationApi'

const BASE = '/generation/judge-benchmark'

/** The numbers, and who judges now: the owner may have chosen otherwise than the benchmark. */
export const loadBenchmark = async () => {
  const [view, { judges }] = await Promise.all([callApi(BASE, benchmarkView), loadModelRoles()])
  if (!view.ok) throw new Error(view.error.error)
  return {
    ...view.value,
    defaults: {
      sound: judges.judge_sound?.modelId ?? null,
      music: judges.judge_music?.modelId ?? null,
    },
  }
}
export type LoadedBenchmark = Awaited<ReturnType<typeof loadBenchmark>>

export type ReadCases = (test: string) => Promise<ApiResult<BenchCases>>
export const readCases: ReadCases = (test) =>
  callApi(`${BASE}/cases/${encodeURIComponent(test)}`, benchCases)

export type ChooseJudge = (subject: JudgeSubject, model: string) => Promise<ApiResult<unknown>>
export const chooseJudge: ChooseJudge = (subject, model) =>
  setRoleDefault(`judge_${subject}`, model)

export const takeAddress = (file: string): string => `${API_V1}${BASE}/takes/${file}`
