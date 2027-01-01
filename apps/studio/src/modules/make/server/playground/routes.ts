/**
 * The Playground's routes (docs/specs/015-studio/playground.md): an account's thread of pictures,
 * uploads, and runs of a role (generate, a whole-picture change), each settled on read once its run
 * lands. Every model run goes through `runRole`, so a hosted run counts under its provider's cap.
 */

import { Hono, type Context } from 'hono'
import { readLatestAsset } from '../../../../server/shared/readLatestAsset'
import { uploadAsset } from '../../../../server/storage'
import { ownerCacheHeaders } from '../../../../server/storage/cacheHeaders'
import { serveLatest, serveObject } from '../../../../server/storage/serveObject'
import { microUsdOf } from '../../../../shared/hosted/providers'
import { jsonOrNull } from '../../../../shared/jsonText'
import {
  bodyFields,
  Codec,
  isPlainObject,
  memberOf,
  PictureFormat,
  PictureSize,
} from '../../../../shared/kernel'
import {
  GENERATE_SIZES,
  GenerateSizes,
  type GenerateSize,
} from '../../../../shared/roles/generateSizes'
import { telemetry } from '../../../../shared/telemetry'
import { EditShape } from '../../../../shared/types/editShape'
import { JobSeed } from '../../../../shared/types/jobSeed'
import type { ModelRole } from '../../../../shared/types/modelRoles'
import { PLAYGROUND_PROJECT_ID } from '../../../../shared/types/playground'
import { RunInputs } from '../../../generation/server/roles/runInputs'
import { readRun, runRole, type RoleRunResult } from '../../../generation/server/roles/runRole'
import { viewOf, type StoredPlaygroundImage } from './repository'
import type { PlaygroundApp } from './types'

const GAME = PLAYGROUND_PROJECT_ID
/** The largest picture the Playground takes, as a studio upload. */
const MAX_UPLOAD_BYTES = 8 * 1024 * 1024
const PROMPT_MAX = 2000
/** The most pictures `newest` asks for; the whole thread is asked for without it. */
const NEWEST_MAX = 500

/** What a change is made of: the picture's bytes, and its size as it is stored. */
const changedPicture = async (bucket: R2Bucket, parent: StoredPlaygroundImage) => {
  const object = parent.assetKey ? await readLatestAsset(bucket, parent.assetKey) : null
  if (!object) return null
  const bytes = new Uint8Array(await object.arrayBuffer())
  const size = PictureSize.ofHeader(bytes)
  return {
    bytes,
    width: size?.width ?? parent.width ?? 1024,
    height: size?.height ?? parent.height ?? 768,
    contentType: object.httpMetadata?.contentType ?? 'image/webp',
  }
}

/** A stored picture's own size; null when it cannot be read (the recorded size then stands). */
const sizeOf = async (
  bucket: R2Bucket,
  assetKey: string,
): Promise<{ width: number; height: number } | null> => {
  const object = await readLatestAsset(bucket, assetKey)
  const size = object ? PictureSize.ofHeader(new Uint8Array(await object.arrayBuffer())) : null
  if (!size) telemetry.degraded('playground', 'landed picture size unread', { assetKey })
  return size ? { width: size.width, height: size.height } : null
}

/** How many of the newest pictures are asked for: absent, or null when it is no number the thread answers. */
const newestOf = (text: string | undefined): number | undefined | null => {
  if (text === undefined) return undefined
  const newest = Number(text)
  return /^\d+$/u.test(text) && newest >= 1 && newest <= NEWEST_MAX ? newest : null
}

const promptOf = (value: unknown): string | null => {
  if (typeof value !== 'string') return null
  const text = value.trim()
  return text === '' || text.length > PROMPT_MAX ? null : text
}

const modelOf = (value: unknown): string | null =>
  typeof value === 'string' && value.trim() !== '' ? value.trim() : null

/** A run's parameters as asked: absent, or values by key; null when they are neither. */
const parametersOf = (value: unknown): Readonly<Record<string, unknown>> | undefined | null =>
  value === undefined ? undefined : isPlainObject(value) ? value : null

const PARAMETERS_REFUSED = 'parameters are values by key'

const EDIT_ROLES = ['change', 'remove'] as const

type EditRequest = {
  readonly prompt: string
  readonly role: 'change' | 'remove'
  readonly modelId: string | null
  readonly shape: EditShape
  /** Null: asked as something other than values by key. */
  readonly parameters: Readonly<Record<string, unknown>> | undefined | null
}

const isUnit = (value: unknown): value is number =>
  typeof value === 'number' && Number.isFinite(value) && value >= 0 && value <= 1

/** An edit's JSON, or null when anything is missing or out of range. */
const readEdit = (value: File | string | null): EditRequest | null => {
  if (typeof value !== 'string') return null
  const body = jsonOrNull(value, Codec.record(Codec.unknown))
  if (body === null) return null
  const prompt = promptOf(body.prompt)
  const role = memberOf(EDIT_ROLES, body.role)
  const decoded = EditShape.decode(body.shape)
  if (!prompt || role === null || !decoded.ok) return null
  const shape = decoded.value
  if (!['circle', 'rect', 'freehand'].includes(shape.kind)) return null
  if (![shape.x, shape.y, shape.width, shape.height].every(isUnit)) return null
  return {
    prompt,
    role,
    modelId: modelOf(body.modelId),
    shape,
    parameters: parametersOf(body.parameters),
  }
}

/** What a removal removes: the prompt after its verb ("remove the red bicycle" names "the red bicycle"). */
const objectOf = (prompt: string): string =>
  prompt.replace(/^\s*(remove|delete)\b\s*/i, '').trim() || prompt

/** A shape's bounding box, normalised and clamped to the picture. */
const boxOf = (shape: EditShape) => ({
  left: shape.x,
  top: shape.y,
  right: Math.min(1, shape.x + shape.width),
  bottom: Math.min(1, shape.y + shape.height),
})

/** A generate request's size: `landscape` when absent, null for one it does not know. */
const sizeOfRequest = (value: unknown): GenerateSize | null =>
  value === undefined ? 'landscape' : GenerateSizes.of(value)

/** A picture as it now stands, and when a team machine took the run it is in. */
type Settled = { readonly image: StoredPlaygroundImage; readonly startedAt: string | null }

const settledAs = (image: StoredPlaygroundImage, startedAt: string | null = null): Settled => ({
  image,
  startedAt,
})

/**
 * Settle a pending picture whose run has landed or failed; a failed local one follows its job when the job is run
 * again (Jobs, Run again): pending while it runs, then settled anew. A hosted call is never run again: another is
 * asked in its place (`/again`).
 */
const settle = async (
  c: Context<PlaygroundApp>,
  image: StoredPlaygroundImage,
): Promise<Settled> => {
  if (!image.runId || !image.route) return settledAs(image)
  const from = image.status
  const follows = from === 'pending' || (from === 'failed' && image.route === 'local')
  if (!follows) return settledAs(image)
  const state = await readRun(c.get('runRoleDeps'), { runId: image.runId, route: image.route })
  if (from === 'failed' && state.status === 'failed') return settledAs(image)
  if (state.status !== 'done' && state.status !== 'failed') {
    if (from === 'pending') return settledAs(image, state.startedAt)
    const reopened = { status: 'pending' as const, error: null, assetKey: null }
    await c.get('playgroundRepository').settle(image.id, from, reopened)
    telemetry.trace('playground', 'picture run again', { imageId: image.id, route: image.route })
    return settledAs({ ...image, ...reopened }, state.startedAt)
  }
  // An edit's run is the model's whole frame: it lands, and the page clips and composites it.
  const landed = state.status === 'done' && image.origin === 'edit'
  const assetKey = state.status === 'done' ? state.assetName : null
  // A model makes the size it makes (Nano Banana answers 1200 × 896 to 1184 × 880): a finished
  // picture records its own size, which the page draws an edit's mask at.
  const size = assetKey && !landed ? await sizeOf(c.env.STUDIO_ASSETS, assetKey) : null
  const outcome = {
    status: landed ? ('landed' as const) : state.status,
    error: state.error,
    assetKey,
  }
  await c.get('playgroundRepository').settle(image.id, from, { ...outcome, size })
  telemetry.trace('playground', 'picture settled', {
    imageId: image.id,
    status: outcome.status,
    route: image.route,
  })
  return settledAs({ ...image, ...outcome, ...size })
}

/** Record a run as a pending picture, or answer why it did not start. */
const recordRun = async (
  c: Context<PlaygroundApp>,
  result: RoleRunResult,
  image: Omit<
    StoredPlaygroundImage,
    | 'role'
    | 'modelId'
    | 'route'
    | 'runId'
    | 'status'
    | 'error'
    | 'assetKey'
    | 'estimateMicroUsd'
    | 'shape'
  > & { readonly shape?: string | null },
  role: ModelRole,
) => {
  if (!result.ok) {
    telemetry.trace('playground', 'run refused', {
      origin: image.origin,
      reason: result.reason,
    })
    return c.json({ error: result.message, reason: result.reason }, 409)
  }
  const stored: StoredPlaygroundImage = {
    ...image,
    role,
    modelId: result.run.plan.modelId,
    route: result.run.route,
    runId: result.run.runId,
    status: 'pending',
    error: null,
    assetKey: null,
    estimateMicroUsd: microUsdOf(result.run.plan.estimateUsd),
    shape: image.shape ?? null,
  }
  await c.get('playgroundRepository').add(stored)
  return c.json({ image: viewOf(stored) }, 202)
}

export const playgroundRoutes = new Hono<PlaygroundApp>()
  .use('/images')
  .use('/images/*')

  // The account's thread, oldest first; pending pictures whose run landed are settled first. `newest` answers the part
  // a page shows: that many of the newest, those not done and the one `with` names, each with its whole work.
  .get('/images', async (c) => {
    const newest = newestOf(c.req.query('newest'))
    if (newest === null) return c.json({ error: `newest is 1 to ${NEWEST_MAX} pictures` }, 400)
    const repository = c.get('playgroundRepository')
    const stored =
      newest === undefined
        ? await repository.list(c.get('uid'))
        : await repository.newestWorks(c.get('uid'), {
            newest,
            holding: c.req.query('with') ?? null,
          })
    const images = await Promise.all(stored.map((image) => settle(c, image)))
    return c.json({ images: images.map(({ image, startedAt }) => viewOf(image, startedAt)) })
  })

  // Upload a picture (multipart: file).
  .post('/images', async (c) => {
    const form = await c.req.formData()
    const file = form.get('file')
    if (!(file instanceof File)) return c.json({ error: 'a picture file is required' }, 400)
    if (file.size > MAX_UPLOAD_BYTES) return c.json({ error: 'the picture is over 8 MiB' }, 413)
    const bytes = new Uint8Array(await file.arrayBuffer())
    const format = PictureFormat.sniff(bytes)
    const dimensions = PictureSize.ofHeader(bytes)
    if (!format || !dimensions)
      return c.json({ error: 'the picture is not a readable PNG, JPEG or WebP' }, 422)
    const id = c.get('newId')()
    const extension = PictureFormat.extensionOf(format)
    await uploadAsset(c.env.STUDIO_ASSETS, {
      game: GAME,
      type: 'playground',
      name: id,
      data: bytes.slice().buffer,
      ext: extension,
      createdBy: `studio:${c.get('uid')}`,
    })
    const stored: StoredPlaygroundImage = {
      id,
      uid: c.get('uid'),
      parentId: null,
      origin: 'upload',
      prompt: null,
      role: null,
      modelId: null,
      route: null,
      runId: null,
      status: 'done',
      error: null,
      assetKey: `${GAME}/playground/${id}`,
      width: dimensions.width,
      height: dimensions.height,
      estimateMicroUsd: 0,
      shape: null,
      createdAt: c.get('now')(),
    }
    await c.get('playgroundRepository').add(stored)
    telemetry.trace('playground', 'picture uploaded', { imageId: id, format })
    return c.json({ image: viewOf(stored) }, 201)
  })

  // Generate a picture from a prompt (JSON: { prompt, modelId?, size?, parameters? }).
  .post('/images/generate', async (c) => {
    const fields = await bodyFields(c.req)
    const prompt = promptOf(fields.prompt)
    if (!prompt) return c.json({ error: 'a prompt is required' }, 400)
    const size = sizeOfRequest(fields.size)
    if (size === null) return c.json({ error: `size is ${GenerateSizes.names()}` }, 400)
    const parameters = parametersOf(fields.parameters)
    if (parameters === null) return c.json({ error: PARAMETERS_REFUSED }, 400)
    const id = c.get('newId')()
    const result = await runRole(c.get('runRoleDeps'), {
      role: 'generate',
      size,
      gameId: GAME,
      modelId: modelOf(fields.modelId),
      runId: id,
      requestedBy: c.get('actor').label,
      prompt,
      seed: JobSeed.fresh(),
      ...(parameters ? { parameters } : {}),
    })
    return recordRun(
      c,
      result,
      {
        id,
        uid: c.get('uid'),
        parentId: null,
        origin: 'generate',
        prompt,
        width: GENERATE_SIZES[size].width,
        height: GENERATE_SIZES[size].height,
        createdAt: c.get('now')(),
      },
      'generate',
    )
  })

  // Iterate on a picture: a whole-picture change (JSON: { prompt, modelId?, parameters? }).
  .post('/images/:id/iterate', async (c) => {
    const parent = await c.get('playgroundRepository').get(c.get('uid'), c.req.param('id'))
    if (!parent) return c.json({ error: 'not found' }, 404)
    if (parent.status !== 'done' || !parent.assetKey)
      return c.json({ error: 'the picture is not ready yet' }, 409)
    const fields = await bodyFields(c.req)
    const prompt = promptOf(fields.prompt)
    if (!prompt) return c.json({ error: 'a prompt is required' }, 400)
    const parameters = parametersOf(fields.parameters)
    if (parameters === null) return c.json({ error: PARAMETERS_REFUSED }, 400)
    const picture = await changedPicture(c.env.STUDIO_ASSETS, parent)
    if (!picture) return c.json({ error: 'the picture is missing from storage' }, 502)
    const id = c.get('newId')()
    const result = await runRole(c.get('runRoleDeps'), {
      role: 'change',
      gameId: GAME,
      modelId: modelOf(fields.modelId),
      runId: id,
      requestedBy: c.get('actor').label,
      instruction: prompt,
      picture,
      seed: JobSeed.fresh(),
      ...(parameters ? { parameters } : {}),
    })
    return recordRun(
      c,
      result,
      {
        id,
        uid: c.get('uid'),
        parentId: parent.id,
        origin: 'iterate',
        prompt,
        width: picture.width,
        height: picture.height,
        createdAt: c.get('now')(),
      },
      'change',
    )
  })

  /**
   * Edit a shape of a picture (multipart: `mask`, the shape's mask PNG, and `edit`, JSON
   * `{ prompt, role, shape, modelId?, parameters? }`): `change` changes it, `remove` removes what the prompt
   * names after its verb. The run's frame lands, and the page composites it (`/composite`).
   */
  .post('/images/:id/edit', async (c) => {
    const parent = await c.get('playgroundRepository').get(c.get('uid'), c.req.param('id'))
    if (!parent) return c.json({ error: 'not found' }, 404)
    if (parent.status !== 'done' || !parent.assetKey)
      return c.json({ error: 'the picture is not ready yet' }, 409)
    const form = await c.req.formData()
    const mask = form.get('mask')
    const edit = readEdit(form.get('edit'))
    if (!edit)
      return c.json({ error: 'an edit needs a prompt, a role (change or remove) and a shape' }, 400)
    if (!(mask instanceof File)) return c.json({ error: "an edit needs the shape's mask" }, 400)
    if (edit.parameters === null) return c.json({ error: PARAMETERS_REFUSED }, 400)
    const picture = await changedPicture(c.env.STUDIO_ASSETS, parent)
    if (!picture) return c.json({ error: 'the picture is missing from storage' }, 502)
    const id = c.get('newId')()
    const result = await runRole(c.get('runRoleDeps'), {
      role: edit.role,
      gameId: GAME,
      modelId: edit.modelId,
      runId: id,
      requestedBy: c.get('actor').label,
      instruction: edit.role === 'remove' ? objectOf(edit.prompt) : edit.prompt,
      picture,
      mask: { bytes: new Uint8Array(await mask.arrayBuffer()) },
      box: boxOf(edit.shape),
      seed: JobSeed.fresh(),
      ...(edit.parameters ? { parameters: edit.parameters } : {}),
    })
    return recordRun(
      c,
      result,
      {
        id,
        uid: c.get('uid'),
        parentId: parent.id,
        origin: 'edit',
        prompt: edit.prompt,
        width: picture.width,
        height: picture.height,
        shape: JSON.stringify(edit.shape),
        createdAt: c.get('now')(),
      },
      edit.role,
    )
  })

  /**
   * Ask a failed hosted picture of its provider once more, with the words, the model and the picture it was asked
   * with; each call has its price. A local run is run again through its job (`/generation/jobs/:id/retry`), and an
   * edit is drawn anew: its mask is not kept.
   */
  .post('/images/:id/again', async (c) => {
    const repository = c.get('playgroundRepository')
    const image = await repository.get(c.get('uid'), c.req.param('id'))
    if (!image) return c.json({ error: 'not found' }, 404)
    const { origin, prompt, runId: failedRunId } = image
    if (
      image.status !== 'failed' ||
      image.route !== 'hosted' ||
      failedRunId === null ||
      prompt === null ||
      (origin !== 'generate' && origin !== 'iterate')
    )
      return c.json({ error: 'this picture cannot be run again' }, 409)
    const parent = image.parentId ? await repository.get(c.get('uid'), image.parentId) : null
    const picture = parent ? await changedPicture(c.env.STUDIO_ASSETS, parent) : null
    if (origin === 'iterate' && !picture)
      return c.json({ error: 'the picture it was made from is gone' }, 409)
    const result = await runRole(c.get('runRoleDeps'), {
      role: origin === 'iterate' ? 'change' : 'generate',
      gameId: GAME,
      modelId: image.modelId,
      runId: c.get('newId')(),
      requestedBy: c.get('actor').label,
      seed: JobSeed.fresh(),
      ...(picture ? { instruction: prompt, picture } : { prompt }),
    })
    if (!result.ok) return c.json({ error: result.message, reason: result.reason }, 409)
    const run = {
      runId: result.run.runId,
      estimateMicroUsd: microUsdOf(result.run.plan.estimateUsd),
    }
    if (!(await repository.askedAgain(image.id, failedRunId, run))) {
      telemetry.degraded('playground', 'a picture was asked again twice; one call has no picture', {
        imageId: image.id,
        runId: run.runId,
      })
      return c.json({ error: 'this picture is already being made again' }, 409)
    }
    telemetry.trace('playground', 'picture run again', { imageId: image.id, route: image.route })
    return c.json({ image: viewOf({ ...image, ...run, status: 'pending', error: null }) }, 202)
  })

  // Store an edit's composite (multipart: file); the picture is then done.
  .post('/images/:id/composite', async (c) => {
    const repository = c.get('playgroundRepository')
    const image = await repository.get(c.get('uid'), c.req.param('id'))
    if (!image) return c.json({ error: 'not found' }, 404)
    if (image.status !== 'landed')
      return c.json({ error: 'the edit is not waiting for its composite' }, 409)
    const form = await c.req.formData()
    const file = form.get('file')
    if (!(file instanceof File)) return c.json({ error: 'the composite file is required' }, 400)
    if (file.size > MAX_UPLOAD_BYTES) return c.json({ error: 'the composite is over 8 MiB' }, 413)
    const bytes = new Uint8Array(await file.arrayBuffer())
    const format = PictureFormat.sniff(bytes)
    if (!format) return c.json({ error: 'the composite is not a readable picture' }, 422)
    const extension = PictureFormat.extensionOf(format)
    await uploadAsset(c.env.STUDIO_ASSETS, {
      game: GAME,
      type: 'playground',
      name: image.id,
      data: bytes.slice().buffer,
      ext: extension,
      createdBy: `studio:${c.get('uid')}`,
    })
    if (!(await repository.composited(image.id, `${GAME}/playground/${image.id}`)))
      return c.json({ error: 'the edit is not waiting for its composite' }, 409)
    telemetry.trace('playground', 'edit composited', { imageId: image.id })
    return c.json({
      image: viewOf({ ...image, status: 'done', assetKey: `${GAME}/playground/${image.id}` }),
    })
  })

  // One picture, settled when its run ended.
  .get('/images/:id', async (c) => {
    const stored = await c.get('playgroundRepository').get(c.get('uid'), c.req.param('id'))
    if (!stored) return c.json({ error: 'not found' }, 404)
    const { image, startedAt } = await settle(c, stored)
    return c.json({ image: viewOf(image, startedAt) })
  })

  // A picture's file, for its owner.
  .get('/images/:id/picture', async (c) => {
    const image = await c.get('playgroundRepository').get(c.get('uid'), c.req.param('id'))
    if (!image?.assetKey) return c.json({ error: 'not found' }, 404)
    const picture = await serveLatest(c.env.STUDIO_ASSETS, image.assetKey, {
      cacheHeaders: ownerCacheHeaders,
    })
    return picture ?? c.json({ error: 'the picture is missing from storage' }, 404)
  })

/**
 * A local run's input for the worker that runs it (no studio credentials): the key in its address is the
 * capability, served only while its job is queued or running.
 */
export const runInputRoutes = new Hono<PlaygroundApp>().get(
  '/run-input/:runId/:input',
  async (c) => {
    const { runId, input } = c.req.param()
    const job = await c.get('runRoleDeps').readLocalJob(runId)
    const inFlight = job?.status === 'queued' || job?.status === 'claimed'
    const key = job && inFlight ? RunInputs.storageKey(job, runId, input) : null
    if (key === null) {
      telemetry.trace('roles', 'run input refused', {
        runId,
        input: input.split('-')[0],
        status: job?.status ?? null,
      })
      return c.notFound()
    }
    const served = await serveObject(c.env.STUDIO_ASSETS, key, {
      cacheHeaders: () => ({ 'Cache-Control': 'private, no-store' }),
    })
    return served ?? c.notFound()
  },
)
