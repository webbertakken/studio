/**
 * Warm on arrival (docs/specs/015-studio/brainstorming.md, Speed): opening the page queues a
 * picture or two that only load the picture model on the workers, so the operator's first
 * brainstorm meets a warm model. A warm-up's file is never stored.
 */

import { Hono } from 'hono'
import {
  DEFAULT_PICTURE_MODEL,
  PICTURE_SIZE,
  WARM_UP_GAME_ID,
  WARM_UP_JOBS,
  WARM_UP_PROMPT,
  WARM_UP_QUIET_SECONDS,
} from '../../../shared/brainstorm/limits'
import { telemetry } from '../../../shared/telemetry'
import { enqueueGraphicsJobs, type EnqueueInput } from '../../generation/server/enqueue'
import { OverrideHolder } from '../../generation/server/modelParameterStore'
import type { BrainstormApp } from './types'

/** One warm-up job: a picture the size Brainstorming paints, of a fixed prompt. */
const warmUpJobOf = (jobId: string, model: string): EnqueueInput => ({
  jobId,
  gameId: WARM_UP_GAME_ID,
  model,
  prompt: WARM_UP_PROMPT,
  task: {
    kind: 'image',
    prompt: WARM_UP_PROMPT,
    width: PICTURE_SIZE,
    height: PICTURE_SIZE,
    seed: 1,
    ext: 'webp',
  },
})

export const warmUpRoutes = new Hono<BrainstormApp>().post('/warm', async (c) => {
  const repository = c.get('brainstormRepository').pictures
  if (await repository.jobChangedWithin(WARM_UP_QUIET_SECONDS)) {
    telemetry.trace('brainstorm', 'warm already', { quietSeconds: WARM_UP_QUIET_SECONDS })
    return c.json({ queued: 0 }, 202)
  }
  const models = await repository.pictureModels()
  const model = (models.find((each) => each.id === DEFAULT_PICTURE_MODEL) ?? models[0])?.id
  if (model === undefined) {
    telemetry.trace('brainstorm', 'warm-up skipped', { reason: 'noPictureModel' })
    return c.json({ queued: 0 }, 202)
  }
  const newId = c.get('newId')
  const jobs = Array.from({ length: WARM_UP_JOBS }, () => warmUpJobOf(`warm-${newId()}`, model))
  await enqueueGraphicsJobs(c.env, jobs, OverrideHolder.ownOf(c.get('uid'), c.get('app')))
  telemetry.trace('brainstorm', 'warm-up queued', { count: jobs.length, model })
  return c.json({ queued: jobs.length }, 202)
})
