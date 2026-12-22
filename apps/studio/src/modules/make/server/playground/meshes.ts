/**
 * The Playground's 3D mode (docs/specs/015-studio/playground.md, "3D"): an account's runs of a mesh
 * model on a picture. A run queues one `mesh` job for the studio workers with the picture as its
 * run input, and is settled on read once the job is done (its GLB stored under
 * `__prototype__/mesh/<runId>`) or failed.
 */

import { Hono, type Context } from 'hono'
import { readLatestAsset } from '../../../../server/shared/readLatestAsset'
import { retryTransientR2Op } from '../../../../server/storage/retryTransientR2Op'
import { isPlainObject, Json, messageOf, PictureFormat, Result } from '../../../../shared/kernel'
import { telemetry } from '../../../../shared/telemetry'
import { JobSeed } from '../../../../shared/types/jobSeed'
import { ModelParameters, type ParameterValues } from '../../../../shared/types/modelParameters'
import { PLAYGROUND_PROJECT_ID, type PlaygroundMesh } from '../../../../shared/types/playground'
import { runInputKey, runInputUrl } from '../../../generation/server/roles/runRole'
import { meshViewOf, type StoredPlaygroundMesh } from './meshRepository'
import { type PictureRunDependencies, PictureRunOutcome, uploadedPicture } from './pictureRuns'
import type { PlaygroundApp } from './types'

const GAME = PLAYGROUND_PROJECT_ID

/** Where a run's GLB lands: the completion route's `<game>/<kind>/<jobId>`. */
const meshAssetKey = (id: string): string => `${GAME}/mesh/${id}`

/** A run brought up to its job (`PictureRunOutcome.follow`); the run as the page now sees it. */
const settled = async (
  c: Context<PlaygroundApp>,
  mesh: StoredPlaygroundMesh,
): Promise<PlaygroundMesh> => {
  if (mesh.status === 'done') return meshViewOf(mesh)
  const job = await c.get('meshDependencies').readJob(mesh.id)
  const change = PictureRunOutcome.follow(mesh.status, job, meshAssetKey(mesh.id))
  if (!change) return meshViewOf(mesh, job)
  const settledAt = change.status === 'pending' ? null : c.get('now')()
  if (await c.get('meshRepository').follow(mesh.id, mesh.status, { ...change, settledAt })) {
    telemetry.trace('playground', change.status === 'pending' ? 'mesh run again' : 'mesh settled', {
      meshId: mesh.id,
      modelId: mesh.modelId,
      from: mesh.status,
      status: change.status,
      error: change.error,
    })
  }
  return meshViewOf({ ...mesh, ...change, settledAt }, job)
}

/**
 * The parameters a run asks (its form's `parameters`: a JSON object by key), or why they cannot be read; none when
 * the field is absent or empty.
 */
const askedParameters = (
  value: File | string | null,
): Result<Readonly<Record<string, unknown>>, string> => {
  if (value === null || (typeof value === 'string' && value.trim() === '')) return Result.ok({})
  const parsed = typeof value === 'string' ? Json.parse(value) : null
  return parsed?.ok === true && isPlainObject(parsed.value)
    ? Result.ok(parsed.value)
    : Result.fail("parameters must be a JSON object of the model's parameters by key")
}

/**
 * The parameters a run of `modelId` is made with (models-and-profiles.md, "A 3D run's options"): what it asks,
 * checked against the model's schema, over its caller's defaults; or why it is refused.
 */
const runParameters = async (
  dependencies: PictureRunDependencies,
  modelId: string,
  asked: Readonly<Record<string, unknown>>,
): Promise<Result<ParameterValues, string>> => {
  const defaults = await dependencies.parameters(modelId)
  const checked = ModelParameters.check(ModelParameters.schemaOf(defaults), asked)
  return checked.ok
    ? Result.ok(ModelParameters.forTask(ModelParameters.overridesOf(defaults), checked.value))
    : checked
}

const modelOf = (value: File | string | null): string | null =>
  typeof value === 'string' && value.trim() !== '' ? value.trim() : null

export const meshRoutes = new Hono<PlaygroundApp>()
  .use('/meshes')
  .use('/meshes/*')

  .get('/meshes/models', async (c) => c.json({ models: await c.get('meshDependencies').models() }))

  // The account's runs, newest first; pending runs whose job ended are settled first.
  .get('/meshes', async (c) => {
    const stored = await c.get('meshRepository').list(c.get('uid'))
    return c.json({ meshes: await Promise.all(stored.map((mesh) => settled(c, mesh))) })
  })

  // Turn a picture into a 3D model (multipart: `file`, the picture, `modelId` and optional `parameters`).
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
    const asked = askedParameters(form.get('parameters'))
    const parameters = asked.ok ? await runParameters(dependencies, modelId, asked.value) : asked
    if (!parameters.ok) return c.json({ error: parameters.violation }, 400)
    const options = ModelParameters.options(parameters.value)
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
      parametersJson: JSON.stringify(parameters.value),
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
          ...(Object.keys(options).length > 0 ? { options } : {}),
        },
      })
    } catch (error) {
      const reason = messageOf(error)
      const settledAt = c.get('now')()
      await repository.follow(id, 'pending', {
        status: 'failed',
        error: reason,
        assetKey: null,
        settledAt,
      })
      telemetry.degraded('playground', 'mesh not queued', {
        meshId: id,
        modelId,
        error: reason,
      })
      return c.json(
        { mesh: meshViewOf({ ...mesh, status: 'failed', error: reason, settledAt }) },
        502,
      )
    }
    telemetry.trace('playground', 'mesh queued', {
      meshId: id,
      modelId,
      format,
      parameters: parameters.value,
    })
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
