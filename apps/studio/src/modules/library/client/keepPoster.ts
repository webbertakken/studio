// A 3D model's picture (information-architecture.md, Library): the browser that shows a model draws it, and the first
// one is kept for the team. Looked up before it is drawn, so a model that has its picture costs one small read.
import type { ApiResult } from '../../../client/api'
import type { LibraryItem } from '../../../shared/library'
import { telemetry } from '../../../shared/telemetry'
import { libraryApi } from './libraryApi'

/** Draws the model in the viewer; null when it is gone or the browser draws none. */
export type DrawModel = () => Promise<Blob | null>

export type PosterApi = {
  readonly item: (id: string) => Promise<ApiResult<LibraryItem>>
  readonly keepPoster: (id: string, picture: Blob) => Promise<ApiResult<LibraryItem>>
}

/** Another browser drew it first: the model has its picture, which is all that was wanted. */
const ALREADY_KEPT = 409

/** Keeps a picture of the model `id`; answers the asset with its picture, or null when none was kept. */
export const keepPosterOf = async (
  id: string,
  draw: DrawModel,
  api: Pick<PosterApi, 'keepPoster'> = libraryApi,
): Promise<LibraryItem | null> => {
  const picture = await draw()
  if (picture === null) {
    telemetry.degraded('library', 'a 3D model could not be drawn; it keeps its glyph', { id })
    return null
  }
  const kept = await api.keepPoster(id, picture)
  if (kept.ok) return kept.value
  if (kept.status !== ALREADY_KEPT)
    telemetry.degraded('library', 'the picture of a 3D model was not kept', {
      id,
      status: kept.status,
      reason: kept.error.error,
    })
  return null
}

/** The same for a viewer that does not know whether the model has its picture (Make). */
export const keepPosterIfWanted = async (
  id: string,
  draw: DrawModel,
  api: PosterApi = libraryApi,
): Promise<void> => {
  const model = await api.item(id)
  if (model.ok && model.value.wantsPoster) await keepPosterOf(id, draw, api)
}
