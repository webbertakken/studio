// The parameters of the mesh models the 3D mode offers (models-and-profiles.md, "Chained mesh model"), each read
// once. A model whose read fails (the call is reported where it is made) shows no stages, so Create still creates.
import type { PlaygroundMeshModel } from '../../../../shared/types/playground'
import { loadModelParameters } from '../../../generation/client/generationApi'
import type { PictureParameters } from '../pictureOptions'

export const loadMeshParameters = async (
  models: ReadonlyArray<PlaygroundMeshModel>,
  load: typeof loadModelParameters = loadModelParameters,
): Promise<PictureParameters['byModel']> => {
  const read = await Promise.all(
    models.map(async (model) => {
      const result = await load(model.id)
      return [model.id, result.ok ? result.value.parameters : []] as const
    }),
  )
  return Object.fromEntries(read.filter(([, parameters]) => parameters.length > 0))
}
