/**
 * Brainstorming's pictures (docs/specs/015-studio/brainstorming.md, Pictures): the rows a part's
 * words become, each with the full prompt its model is given (the style appended) and a fresh
 * seed; queuing them as image jobs under the game id `brainstorm`; setting aside the queued ones
 * the operator moved away from; queuing one again; and serving a picture to its owner.
 */

import { Hono } from 'hono'
import { readLatestAsset } from '../../../server/shared/readLatestAsset'
import {
  BRAINSTORM_GAME_ID,
  MAX_QUEUED_PICTURES,
  PICTURE_SIZE,
} from '../../../shared/brainstorm/limits'
import { fullPromptOf } from '../../../shared/brainstorm/prompts'
import { type PlayerUid } from '../../../shared/kernel'
import { telemetry } from '../../../shared/telemetry'
import type { PictureSlot, PictureStyle } from '../../../shared/types/brainstorm'
import { JobSeed } from '../../../shared/types/jobSeed'
import { enqueueGraphicsJobs, type EnqueueInput } from '../../generation/server/enqueue'
import { OverrideHolder } from '../../generation/server/modelParameterStore'
import { pictureModelOf, refuse, type BrainstormContext } from './http'
import type { BrainstormRepository } from './repository'
import type { StoredPicture } from './rows'
import type { BrainstormApp } from './types'

const NOT_FOUND = { error: 'not found' } as const

export type PictureWords = { readonly direction: string; readonly prompt: string }

/** The rows of a set of pictures written in one part: one shared `createdAt`. */
export const picturesOf = (
  input: {
    readonly brainstormId: string
    readonly uid: PlayerUid
    readonly queryId: string
    readonly slot: PictureSlot
    readonly style: PictureStyle
    readonly modelId: string
    readonly createdAt: string
    readonly newId: () => string
    readonly seed?: () => number
    /** The first picture's position: a Gallery batch follows the takes written before. */
    readonly firstPosition?: number
  },
  words: ReadonlyArray<PictureWords>,
): StoredPicture[] =>
  words.map((each, index) => ({
    id: input.newId(),
    brainstormId: input.brainstormId,
    uid: input.uid,
    queryId: input.queryId,
    slot: input.slot,
    position: (input.firstPosition ?? 0) + index,
    direction: each.direction,
    prompt: each.prompt,
    fullPrompt: fullPromptOf(each.prompt, input.style),
    modelId: input.modelId,
    seed: (input.seed ?? JobSeed.fresh)(),
    createdAt: input.createdAt,
  }))

/** A picture's image job: its id is the picture's, its prompt the full prompt (blueprint A6). */
export const pictureJobOf = (picture: StoredPicture): EnqueueInput => ({
  jobId: picture.id,
  gameId: BRAINSTORM_GAME_ID,
  model: picture.modelId,
  prompt: picture.fullPrompt,
  task: {
    kind: 'image',
    prompt: picture.fullPrompt,
    width: PICTURE_SIZE,
    height: PICTURE_SIZE,
    seed: picture.seed,
    ext: 'webp',
  },
})

/** Whether the operator may queue `count` more pictures (spec, Pictures: Limit). */
export const pictureRoomFor = async (
  repository: BrainstormRepository,
  uid: PlayerUid,
  count: number,
): Promise<boolean> =>
  (await repository.pictures.countInFlightPictures(uid)) + count <= MAX_QUEUED_PICTURES

/** Queue pictures as one batch of image jobs. */
export const queuePictures = async (
  c: BrainstormContext,
  pictures: ReadonlyArray<StoredPicture>,
  slot: PictureSlot,
): Promise<void> => {
  const [first] = pictures
  if (first === undefined) return
  await enqueueGraphicsJobs(
    c.env,
    pictures.map(pictureJobOf),
    OverrideHolder.ownOf(c.get('uid'), c.get('app')),
  )
  telemetry.trace('brainstorm', 'pictures queued', {
    count: pictures.length,
    model: first.modelId,
    slot,
  })
}

export const pictureRoutes = new Hono<BrainstormApp>()
  // Make picture: queue a failed or superseded picture again, with a fresh seed.
  .post('/pictures/:id/retry', async (c) => {
    const repository = c.get('brainstormRepository')
    const uid = c.get('uid')
    const row = await repository.pictures.getPicture(uid, c.req.param('id'))
    if (row === null) return c.json(NOT_FOUND, 404)
    const current = await repository.pictureView(uid, row)
    if (current.state !== 'failed' && current.state !== 'superseded')
      return c.json({ picture: current })
    const brainstorm = await repository.getBrainstorm(uid, row.brainstormId)
    if (brainstorm === null) return c.json(NOT_FOUND, 404)
    const offered = await repository.pictures.pictureModels()
    const modelId = offered.some((model) => model.id === row.modelId)
      ? row.modelId
      : await pictureModelOf(c, brainstorm)
    if (modelId === null) return refuse(c, 'noPictureModel')
    if (!(await pictureRoomFor(repository, uid, 1))) return refuse(c, 'pictureLimit')
    const picture: StoredPicture = { ...row, modelId, seed: JobSeed.fresh() }
    await repository.pictures.requeuePicture(uid, picture.id, picture.seed, modelId)
    await enqueueGraphicsJobs(
      c.env,
      [pictureJobOf(picture)],
      OverrideHolder.ownOf(uid, c.get('app')),
    )
    telemetry.trace('brainstorm', 'picture retried', { model: modelId, slot: row.slot })
    const stored = await repository.pictures.getPicture(uid, picture.id)
    return stored === null
      ? c.json(NOT_FOUND, 404)
      : c.json({ picture: await repository.pictureView(uid, stored) })
  })

  // A picture's file, to its owner only (spec, Pictures: Storage).
  .get('/pictures/:id/image', async (c) => {
    const row = await c
      .get('brainstormRepository')
      .pictures.getPicture(c.get('uid'), c.req.param('id'))
    if (row === null) return c.json(NOT_FOUND, 404)
    const object = await readLatestAsset(
      c.env.STUDIO_ASSETS,
      `${BRAINSTORM_GAME_ID}/image/${row.id}`,
    )
    if (object === null) return c.json(NOT_FOUND, 404)
    return new Response(object.body, {
      headers: {
        'Content-Type': object.httpMetadata?.contentType ?? 'image/webp',
        'Cache-Control': 'private, max-age=31536000, immutable',
      },
    })
  })
