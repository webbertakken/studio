import { Hono } from 'hono'
import { database as appDatabase } from '../../../../server/db/database'
import { AssetFolder } from '../../../../server/storage/assetFolder'
import { OwnersProjects } from '../../../../server/storage/ownersProjects'
import { JobMaker, mayQueue, mayReadRun } from '../../../../server/storage/privateProjects'
import { jsonOrNull } from '../../../../shared/jsonText'
import {
  Codec,
  type Decoder,
  isPlainObject,
  PictureFormat,
  PictureSize,
  memberOf,
} from '../../../../shared/kernel'
import { type GenerateSize, GenerateSizes } from '../../../../shared/roles/generateSizes'
import { telemetry } from '../../../../shared/telemetry'
import { JobSeed } from '../../../../shared/types/jobSeed'
import { MODEL_ROLES } from '../../../../shared/types/modelRoles'
import {
  checkDeliverTo,
  deliverDoneJobSafely,
  rememberDeliverTo,
} from '../../../apps/server/jobDeliveries'
import { deliveryWorld } from '../../../apps/server/routes'
/**
 * Runs (public-api.md, Runs): the one way for a caller to run a role; the studio picks the route, local or hosted.
 * `POST /runs` is multipart: `run`, the run as JSON, and the `picture` and `mask` files a change or a removal works
 * on. `GET /runs/:id?route=` reads its state; a done run whose caller named a destination starts its delivery.
 */
import { OverrideHolder } from '../modelParameterStore'
import { runRoleDependenciesOf } from '../roles/dependencies'
import { readRun, runRole } from '../roles/runRole'
import type { GraphicsApp } from '../types'
import { defer } from './queueTasks'

/** A run's input file is at most 8 MiB. */
export const RUN_INPUT_MAX_BYTES = 8 * 1024 * 1024

const unit = Codec.number
const decodeRun = Codec.object({
  role: Codec.oneOf(MODEL_ROLES),
  project: Codec.string,
  runId: Codec.optional(Codec.string),
  modelId: Codec.optional(Codec.nullable(Codec.string)),
  prompt: Codec.optional(Codec.string),
  size: Codec.optional(Codec.string),
  instruction: Codec.optional(Codec.string),
  box: Codec.optional(Codec.object({ left: unit, top: unit, right: unit, bottom: unit })),
  seed: Codec.optional(Codec.number),
  deliverTo: Codec.optional(Codec.object({ app: Codec.string, destination: Codec.string })),
  /** The local model's parameters by key, checked against its schema when the run is planned. */
  parameters: Codec.optional(Codec.unknown),
})

/** A run as its caller asks for it. */
type RunRequest = typeof decodeRun extends Decoder<infer Run> ? Run : never

const RUN_ID = /^[a-zA-Z0-9_-]{1,128}$/

const fileOf = async (value: File | string | null) => {
  if (!(value instanceof File)) return null
  if (value.size > RUN_INPUT_MAX_BYTES) return 'too large' as const
  return new Uint8Array(await value.arrayBuffer())
}

type RunForm =
  | {
      readonly ok: true
      readonly run: RunRequest
      readonly runId: string
      readonly size: GenerateSize | undefined
      readonly picture: RunPicture | undefined
      readonly mask: Uint8Array | undefined
    }
  | { readonly ok: false; readonly status: 400 | 413 | 422; readonly error: string }

type RunPicture = {
  readonly bytes: Uint8Array
  readonly width: number
  readonly height: number
  readonly contentType: string
}

const refused = (status: 400 | 413 | 422, error: string): RunForm => ({ ok: false, status, error })

/** A run's picture with its size and type, or why it cannot be read. */
const pictureOf = (bytes: Uint8Array): RunPicture | null => {
  const format = PictureFormat.sniff(bytes)
  const dimensions = PictureSize.ofHeader(bytes)
  if (!format || !dimensions) return null
  return { bytes, ...dimensions, contentType: PictureFormat.contentTypeOf(format) }
}

/** The run a `POST /runs` form asks for, checked, or the refusal it earns. */
const readRunForm = async (form: FormData | null): Promise<RunForm> => {
  if (form === null) return refused(400, 'a run is multipart: run, and its picture and mask')
  const field = form.get('run')
  const decoded = decodeRun(typeof field === 'string' ? jsonOrNull(field, Codec.unknown) : null)
  if (!decoded.ok) return refused(400, 'the run field must be a run as JSON')
  const run = decoded.value
  const projectRefusal = AssetFolder.projectRefusal(run.project)
  if (projectRefusal !== null) return refused(400, projectRefusal)
  if (run.parameters !== undefined && !isPlainObject(run.parameters))
    return refused(400, 'parameters are values by key')
  const runId = run.runId ?? crypto.randomUUID()
  if (!RUN_ID.test(runId)) return refused(400, 'a run id is 1 to 128 letters, digits, - or _')
  const size = run.size === undefined ? undefined : GenerateSizes.of(run.size)
  if (size === null) return refused(400, `unknown size ${run.size ?? ''}`)
  const [pictureBytes, mask] = await Promise.all([
    fileOf(form.get('picture')),
    fileOf(form.get('mask')),
  ])
  if (pictureBytes === 'too large' || mask === 'too large')
    return refused(413, 'a run input is at most 8 MiB')
  const picture = pictureBytes ? pictureOf(pictureBytes) : undefined
  if (picture === null) return refused(422, 'the picture is not a readable picture')
  return { ok: true, run, runId, size, picture, mask: mask ?? undefined }
}

export const runRoutes = new Hono<GraphicsApp>()
  .post('/runs', async (c) => {
    const read = await readRunForm(await c.req.formData().catch(() => null))
    if (!read.ok) return c.json({ error: read.error }, read.status)
    const { run, runId, size, picture, mask } = read
    const closed = OwnersProjects.refusal(c.get('role'), run.project)
    if (closed !== null) return c.json(closed, 403)
    const asset = `${run.project}/image/${runId}`
    const maker = JobMaker.of({ uid: c.get('uid'), app: c.get('app') })
    if (!(await mayQueue(c.env.STUDIO_DB, { project: run.project, id: runId }, maker)))
      return c.json({ error: 'Run not found' }, 404)
    if (run.deliverTo) {
      const checked = await checkDeliverTo(appDatabase(c.env.STUDIO_DB), run.deliverTo, asset)
      if (!checked.ok) return c.json({ error: checked.reason, code: 'bad_deliver_to' }, 400)
    }
    const origin = new URL(c.req.url).origin
    const result = await runRole(
      runRoleDependenciesOf(c.env, origin, () => OverrideHolder.ownOf(c.get('uid'), c.get('app'))),
      {
        role: run.role,
        gameId: run.project,
        modelId: run.modelId ?? null,
        runId,
        requestedBy: c.get('actor').label,
        ...(run.prompt === undefined ? {} : { prompt: run.prompt }),
        ...(size === undefined ? {} : { size }),
        ...(run.instruction === undefined ? {} : { instruction: run.instruction }),
        ...(picture ? { picture } : {}),
        ...(mask ? { mask: { bytes: mask } } : {}),
        ...(run.box === undefined ? {} : { box: run.box }),
        ...(isPlainObject(run.parameters) ? { parameters: run.parameters } : {}),
        seed: run.seed ?? JobSeed.fresh(),
      },
    )
    if (!result.ok) {
      telemetry.trace('generation', 'run refused', { project: run.project, reason: result.reason })
      return c.json({ error: result.message, reason: result.reason }, 409)
    }
    if (run.deliverTo)
      await rememberDeliverTo(
        appDatabase(c.env.STUDIO_DB),
        { jobId: runId, deliverTo: run.deliverTo, asset, requestedBy: c.get('uid') },
        new Date(),
      )
    telemetry.trace('generation', 'run started', {
      project: run.project,
      runId,
      route: result.run.route,
      role: run.role,
    })
    return c.json(
      {
        run: {
          runId,
          route: result.run.route,
          status: result.run.status,
          asset,
          model: result.run.plan.modelId,
          estimateUsd: result.run.plan.estimateUsd,
        },
      },
      201,
    )
  })

  .get('/runs/:id', async (c) => {
    const route = memberOf(['local', 'hosted'] as const, c.req.query('route'))
    if (route === null) return c.json({ error: 'route must be local or hosted' }, 400)
    const runId = c.req.param('id')
    const reader = {
      maker: JobMaker.of({ uid: c.get('uid'), app: c.get('app') }),
      role: c.get('role'),
    }
    if (!(await mayReadRun(c.env.STUDIO_DB, runId, reader)))
      return c.json({ error: 'Run not found' }, 404)
    const state = await readRun(
      runRoleDependenciesOf(c.env, new URL(c.req.url).origin, () =>
        OverrideHolder.ownOf(c.get('uid'), c.get('app')),
      ),
      {
        runId,
        route,
      },
    )
    if (state.status === 'done')
      defer(
        c,
        deliverDoneJobSafely(() => deliveryWorld(c.env), runId),
      )
    return c.json({ run: state })
  })
