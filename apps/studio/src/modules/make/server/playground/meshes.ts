/**
 * The Playground's 3D mode (docs/specs/015-studio/playground.md, "3D"): an account's runs of a mesh
 * model on a picture. A run queues one `mesh` job for the studio workers with the picture as its
 * run input, and is settled on read once the job is done (its GLB stored under
 * `__prototype__/mesh/<runId>`) or failed.
 */

import { messageOf, PictureFormat, telemetry } from '../../../../shared/kernel'
import { PROTOTYPE_PROJECT_ID } from '../../../../shared/kernel'
import { Hono, type Context } from 'hono'
import { requireGameAccess } from '../../../../shared/auth/gameAccess'
import { retryTransientR2Op } from '../../../../shared/storage/retryTransientR2Op'
import { JobSeed } from '../../../../shared/types/jobSeed'
import { readLatestAsset } from '../../../../server/shared/readLatestAsset'
import { runInputKey, runInputUrl } from '../../../generation/server/roles/runRole'
import { meshViewOf, type StoredPlaygroundMesh } from './meshRepository'
import { PictureRunOutcome, uploadedPicture } from './pictureRuns'
import type { PlaygroundApp } from './types'

const GAME = PROTOTYPE_PROJECT_ID

/** Where a run's GLB lands: the completion route's `<game>/<kind>/<jobId>`. */
const meshAssetKey = (id: string): string => `${GAME}/mesh/${id}`

/** Settle a pending run from its job; the run as it now stands. */
const settled = async (
  c: Context<PlaygroundApp>,
  mesh: StoredPlaygroundMesh,
): Promise<StoredPlaygroundMesh> => {
  if (mesh.status !== 'pending') return mesh
  const job = await c.get('meshDependencies').readJob(mesh.id)
  const outcome = PictureRunOutcome.of(job, meshAssetKey(mesh.id))
  if (!outcome) return mesh
  const settledAt = c.get('now')()
  if (await c.get('meshRepository').settle(mesh.id, { ...outcome, settledAt })) {
    telemetry.trace('studioPlayground', 'mesh settled', {
      meshId: mesh.id,
      modelId: mesh.modelId,
      status: outcome.status,
      error: outcome.error,
    })
  }
  return { ...mesh, ...outcome, settledAt }
}

const modelOf = (value: FormDataEntryValue | null): string | null =>
  typeof value === 'string' && value.trim() !== '' ? value.trim() : null

export const meshRoutes = new Hono<PlaygroundApp>()
  .use(
    '/meshes',
    requireGameAccess(() => GAME),
  )
  .use(
    '/meshes/*',
    requireGameAccess(() => GAME),
  )

  .get('/meshes/models', async (c) => c.json({ models: await c.get('meshDependencies').models() }))

  // The account's runs, newest first; pending runs whose job ended are settled first.
  .get('/meshes', async (c) => {
    const stored = await c.get('meshRepository').list(c.get('uid'))
    const meshes = await Promise.all(stored.map((mesh) => settled(c, mesh)))
    return c.json({ meshes: meshes.map(meshViewOf) })
  })

  // Turn a picture into a 3D model (multipart: `file`, the picture, and `modelId`).
  .post('/meshes', async (c) => {
    const form = await c.req.formData()
    const picture = await uploadedPicture(form.get('file'))
    const modelId = modelOf(form.get('modelId'))
    if (!picture.ok) return c.json({ error: picture.error }, picture.status)
    if (!modelId) return c.json({ error: 'a model is required' }, 400)
    const dependencies = c.get('meshDependencies')
    if (!(await dependencies.models()).some((model) => model.id === modelId)) {
      return c.json({ error: `"${modelId}" is not an enabled 3D model` }, 400)
    }
    const { bytes, format } = picture
    const id = c.get('newId')()
    const pictureKey = runInputKey(GAME, id, 'picture')
    await dependencies.putInput(pictureKey, bytes, PictureFormat.contentTypeOf(format))
    const seed = JobSeed.fresh()
    const mesh: StoredPlaygroundMesh = {
      id,
      uid: c.get('uid'),
      modelId,
      status: 'pending',
      error: null,
      pictureKey,
      assetKey: null,
      seed,
      createdAt: c.get('now')(),
      settledAt: null,
    }
    const repository = c.get('meshRepository')
    await repository.add(mesh)
    try {
      await dependencies.enqueue({
        jobId: id,
        gameId: GAME,
        model: modelId,
        prompt: '',
        task: {
          kind: 'mesh',
          imageUrl: runInputUrl(dependencies.origin, id, 'picture'),
          seed,
          ext: 'glb',
        },
      })
    } catch (error) {
      const reason = messageOf(error)
      const settledAt = c.get('now')()
      await repository.settle(id, { status: 'failed', error: reason, assetKey: null, settledAt })
      telemetry.degraded('studioPlayground', 'mesh not queued', {
        meshId: id,
        modelId,
        error: reason,
      })
      return c.json(
        { mesh: meshViewOf({ ...mesh, status: 'failed', error: reason, settledAt }) },
        502,
      )
    }
    telemetry.trace('studioPlayground', 'mesh queued', { meshId: id, modelId, format })
    return c.json({ mesh: meshViewOf(mesh) }, 201)
  })

  // A run's GLB, for its owner.
  .get('/meshes/:id/model', async (c) => {
    const mesh = await c.get('meshRepository').get(c.get('uid'), c.req.param('id'))
    if (!mesh?.assetKey) return c.json({ error: 'not found' }, 404)
    const object = await readLatestAsset(c.env.STUDIO_ASSETS, mesh.assetKey)
    if (!object) return c.json({ error: 'the model is missing from storage' }, 404)
    return new Response(object.body, {
      headers: {
        'Content-Type': 'model/gltf-binary',
        'Cache-Control': 'private, max-age=31536000, immutable',
      },
    })
  })

  // A run's picture, for its owner.
  .get('/meshes/:id/picture', async (c) => {
    const mesh = await c.get('meshRepository').get(c.get('uid'), c.req.param('id'))
    if (!mesh) return c.json({ error: 'not found' }, 404)
    const object = await retryTransientR2Op(() => c.env.STUDIO_ASSETS.get(mesh.pictureKey), {
      label: `get ${mesh.pictureKey}`,
    })
    if (!object) return c.json({ error: 'the picture is missing from storage' }, 404)
    return new Response(object.body, {
      headers: {
        'Content-Type': object.httpMetadata?.contentType ?? 'application/octet-stream',
        'Cache-Control': 'private, max-age=31536000, immutable',
      },
    })
  })
