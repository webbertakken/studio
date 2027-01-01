// The benchmark of picture models as the app reads it (picture-benchmark.md).
import { type ApiResult, callApi } from '../../../../../client/api'
import { API_V1 } from '../../../../../shared/apiPaths'
import {
  type Comparison,
  comparison,
} from '../../../../../shared/pictureBenchmark/pictureBenchmark'
import type { BenchMode } from '../../../../../shared/types/bench'
import { roleOfBenchMode } from '../../../../../shared/types/modelRoles'
import { setRoleDefault } from '../../generationApi'

const BASE = '/generation/picture-benchmark'

/** What the page shows, as its address names it; the studio fills in what is not named. */
export type PicturesPlace = {
  readonly mode: BenchMode
  readonly reference: string | null
  readonly other: string | null
  /** The case a link leads to. */
  readonly caseId: string | null
}

export const loadComparison = async ({
  mode,
  reference,
  other,
}: Omit<PicturesPlace, 'caseId'>): Promise<Comparison> => {
  const query = new URLSearchParams({
    mode,
    ...(reference === null ? {} : { reference }),
    ...(other === null ? {} : { other }),
  })
  const answer = await callApi(`${BASE}?${query}`, comparison)
  if (!answer.ok) throw new Error(answer.error.error)
  return answer.value
}

export type PutToWork = (mode: BenchMode, model: string) => Promise<ApiResult<unknown>>
export const putToWork: PutToWork = (mode, model) => setRoleDefault(roleOfBenchMode(mode), model)

export const pictureAddress = (file: string): string => `${API_V1}${BASE}/pictures/${file}`
