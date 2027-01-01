// The benchmark of picture models as the app reads it (picture-benchmark.md).
import { z } from 'zod'
import { type ApiResult, callApi } from '../../../../../client/api'
import { API_V1 } from '../../../../../shared/apiPaths'
import {
  type Comparison,
  comparison,
  type OwnerSaid,
  type OwnerSays,
  type ShownResult,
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

/** What the owner says of a run, kept with it. */
export type Say = (
  result: Pick<ShownResult, 'caseId' | 'modelId' | 'runAt'>,
  said: OwnerSaid,
) => Promise<ApiResult<unknown>>
export const say: Say = ({ caseId, modelId, runAt }, { verdict, note }) =>
  callApi(`${BASE}/results/${caseId}/${modelId}/said`, z.unknown(), {
    method: 'PUT',
    body: JSON.stringify({ runAt, verdict, note } satisfies OwnerSays),
  })

export const pictureAddress = (file: string): string => `${API_V1}${BASE}/pictures/${file}`
