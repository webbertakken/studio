/**
 * What Brainstorming's routes share (docs/specs/015-studio/brainstorming.md): named refusals, the
 * UTC day, a brainstorm's picture model, and deleting pictures' R2 objects.
 */

import type { Context } from 'hono'
import { DEFAULT_PICTURE_MODEL } from '../../../shared/brainstorm/limits'
import { REFUSAL_SENTENCES, REFUSAL_STATUS } from '../../../shared/brainstorm/refusals'
import { memberOf } from '../../../shared/kernel'
import { chunksOf } from '../../../shared/kernel'
import { telemetry } from '../../../shared/telemetry'
import {
  PICTURE_STYLE_IDS,
  type BrainstormRefusalCode,
  type PictureStyle,
} from '../../../shared/types/brainstorm'
import { pictureKeyOf, type StoredBrainstorm } from './rows'
import type { BrainstormApp } from './types'

export type BrainstormContext = Context<BrainstormApp>

/** R2 deletes at most this many keys a call. */
const R2_DELETE_CHUNK = 1000

/** Answer a named refusal, traced with its code (blueprint A14). */
export const refuse = (
  c: BrainstormContext,
  code: BrainstormRefusalCode,
  error: string = REFUSAL_SENTENCES[code],
) => {
  telemetry.trace('brainstorm', 'refused', { code })
  return c.json({ error, code }, REFUSAL_STATUS[code])
}

/** The UTC day of a moment, `YYYY-MM-DD`. */
export const pictureStyleOf = (value: unknown): PictureStyle | null =>
  memberOf(PICTURE_STYLE_IDS, value)

/** A brainstorm's picture model: the one it chose, or the default when that one is offered. */
export const pictureModelOf = async (
  c: BrainstormContext,
  brainstorm: Pick<StoredBrainstorm, 'pictureModelId'>,
): Promise<string | null> => {
  const models = await c.get('brainstormRepository').pictures.pictureModels()
  const chosen = models.find((model) => model.id === brainstorm.pictureModelId)
  if (chosen) return chosen.id
  return (models.find((model) => model.id === DEFAULT_PICTURE_MODEL) ?? models[0])?.id ?? null
}

/**
 * A `pictureModelId` field: absent (undefined), null, or an id `GET /models` lists; anything else
 * is invalid (`false`).
 */
export const pictureModelIdOf = async (
  c: BrainstormContext,
  value: unknown,
): Promise<string | null | undefined | false> => {
  if (value === undefined || value === null) return value
  if (typeof value !== 'string') return false
  const models = await c.get('brainstormRepository').pictures.pictureModels()
  return models.some((model) => model.id === value) ? value : false
}

/** Delete pictures' R2 objects after the answer, in chunks R2 takes. */
export const deletePictureObjects = (c: BrainstormContext, pictureIds: ReadonlyArray<string>) => {
  if (pictureIds.length === 0) return
  const keys = pictureIds.map(pictureKeyOf)
  const chunks = chunksOf(keys, R2_DELETE_CHUNK)
  c.get('background')(
    Promise.all(chunks.map((chunk) => c.env.STUDIO_ASSETS.delete(chunk))).catch(
      (error: unknown) => {
        telemetry.degraded('brainstorm', 'pictures not deleted from R2', {
          count: keys.length,
          error,
        })
      },
    ),
  )
}
