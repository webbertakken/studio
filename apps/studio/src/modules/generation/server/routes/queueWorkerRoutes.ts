/**
 * Worker-facing queue routes (mounted under worker-token auth):
 *   POST /workers/:id/jobs/:jobId/complete     — multipart image upload (only path
 *                                                that still flows over HTTP — R2
 *                                                multipart doesn't fit cleanly into
 *                                                WS frames).  All other worker-side
 *                                                traffic flows over the WS owned by
 *                                                the WorkerConnections DO.
 */

import { telemetry, describeDecodeFailure, Json } from '../../../../shared/kernel'
import { sha256Hex, Text } from '../../../../shared/kernel'
import { and, eq } from 'drizzle-orm'
import { Hono } from 'hono'
import { graphicsJobs, studioWorkers } from '../../../../server/db/graphicsSchema'
import { UNVERSIONED_ASSET_GAMES, WARM_UP_GAME_ID } from '../../../../shared/brainstorm/limits'
import { findGame } from '../../../../shared'
import { assetBucketOf, type AssetBuckets } from '../../../../shared/storage/assetBucket'
import { uploadAsset } from '../../../../shared/storage'
import { putLatestAsset, type LatestAssetInput } from '../../../../shared/storage/putLatestAsset'
import {
  ConversionReportCheck,
  decodeConversionReport,
  MODEL_CONVERSION_EXTENSION,
  ModelConversionLimits,
} from '../../../../shared/types/modelConversion'
import { SVG_EXTENSION, SvgDrawing } from '../../../../shared/types/svgDrawing'
import { formText } from '../../../../server/shared/formText'
import { countCompletion } from '../contribution'
import { workerLog } from '../logging'
import { extractGenerationMeta } from '../pngMetadata'
import type { WorkerApp } from '../types'
import { VERIFICATION_GAME_ID, writeLiveCheckResult } from '../verification/liveCheck'
import { requireWorkerToken } from '../workerAuth'
import { notifyJobCompleted } from '../WorkerConnections/doClient'
import { defer, invalidateJobStore } from './queueJobStore'
import { nowIso } from './timestamps'

/**
 * Upload hardening for the multipart `/complete` route.
 *
 * Only known media extensions are accepted, and the stored R2 content-type is
 * derived from the *validated* extension — never from the worker-supplied
 * `file.type` — so a compromised/leaked worker token cannot store
 * `text/html` / `image/svg+xml` that would be served back as active content
 * (stored XSS on the assets domain). SVG is excluded here: only an `svg` job's passive drawing is taken, as
 * opaque bytes (`uploadContentTypeOf`).
 */
const ALLOWED_UPLOAD_CONTENT_TYPES: Readonly<Record<string, string>> = {
  webp: 'image/webp',
  png: 'image/png',
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  gif: 'image/gif',
  wav: 'audio/wav',
  mp3: 'audio/mpeg',
  ogg: 'audio/ogg',
  mp4: 'video/mp4',
  webm: 'video/webm',
  // A mesh job's 3D model (binary glTF); a model, never active content.
  glb: 'model/gltf-binary',
  // A model conversion's ONNX file: opaque bytes, served for download only.
  [MODEL_CONVERSION_EXTENSION]: 'application/octet-stream',
}

/**
 * The stored content type of an upload, or undefined when the extension is refused: the media allowlist, and
 * `svg` from an `svg` job only, stored as `application/octet-stream` so no asset route renders it
 * (playground.md, "SVG").
 */
const uploadContentTypeOf = (extension: string, kind: string): string | undefined =>
  extension === SVG_EXTENSION
    ? kind === 'svg'
      ? 'application/octet-stream'
      : undefined
    : ALLOWED_UPLOAD_CONTENT_TYPES[extension]

/** Reject uploads larger than this before buffering the file into memory / R2. */
const MAX_UPLOAD_BYTES = 25 * 1024 * 1024 // 25 MiB

/**
 * Why a conversion's report cannot be stored with its file, or null: it must decode as a conversion
 * report (model-conversion.md, "The result") naming the uploaded file's sha256 and size, so a job
 * never completes with a partial report.
 */
async function conversionReportRefusal(
  generationMeta: string | null,
  file: ArrayBuffer,
): Promise<string | null> {
  if (generationMeta === null) return 'conversion report: generationMeta is required'
  const parsed = Json.parse(generationMeta)
  if (!parsed.ok) return 'conversion report: generationMeta is not JSON'
  const report = decodeConversionReport(parsed.value)
  if (!report.ok) {
    return `conversion report: ${describeDecodeFailure(report.violation)}`
  }
  const mismatch = ConversionReportCheck.against(report.value, {
    sha256: await sha256Hex(file),
    bytes: file.byteLength,
  })
  return mismatch === null ? null : `conversion report: ${mismatch}`
}

/**
 * Why a result's generation metadata cannot be stored with it, or null: past the report cap (it
 * rides in a D1 text cell, so it is refused instead of failing the write), or, for a conversion, a
 * report that does not describe the file.
 */
async function generationMetaRefusal(
  kind: string,
  generationMeta: string | null,
  file: ArrayBuffer,
): Promise<{ readonly status: 413 | 422; readonly error: string } | null> {
  if (generationMeta !== null && generationMeta.length > ModelConversionLimits.maxReportBytes) {
    return { status: 413, error: 'generationMeta too large' }
  }
  if (kind !== 'model_convert') return null
  const refusal = await conversionReportRefusal(generationMeta, file)
  return refusal === null ? null : { status: 422, error: refusal }
}

/**
 * Why a result cannot be stored, or null: its generation metadata (above), or a drawing that is not passive
 * (studio-access.md, "Upload hardening").
 */
async function resultRefusal(
  kind: string,
  extension: string,
  generationMeta: string | null,
  file: ArrayBuffer,
): Promise<{ readonly status: 413 | 422; readonly error: string } | null> {
  const metaRefusal = await generationMetaRefusal(kind, generationMeta, file)
  if (metaRefusal !== null || extension !== SVG_EXTENSION) return metaRefusal
  const drawingRefusal = SvgDrawing.refusal(new TextDecoder().decode(file))
  return drawingRefusal === null ? null : { status: 422, error: `drawing: ${drawingRefusal}` }
}

/** Where an asset name stores: its game prefix, its type folder and its name. */
function assetPathOf(
  assetName: string,
  gameId: string,
  jobId: string,
): { readonly game: string; readonly type: string; readonly name: string } {
  const parts = assetName.split('/')
  const name = parts.pop() ?? jobId
  const type = parts.pop() ?? 'creatures'
  return { game: parts.join('/') || gameId, type, name }
}

/**
 * Store a finished job's file; answers how long the storage took. A game whose assets are made
 * once (Brainstorming) stores one `latest` object with one put; every other game keeps its
 * versions (asset-storage.md, "Unversioned games").
 */
async function storeResult(
  buckets: AssetBuckets,
  gameId: string,
  input: LatestAssetInput & { readonly createdBy: string; readonly unversioned: boolean },
): Promise<number> {
  // A warm-up only loads the model on the worker; its picture is dropped (brainstorming.md, Speed).
  if (gameId === WARM_UP_GAME_ID) return 0
  const bucket = assetBucketOf(buckets, gameId)
  const started = Date.now()
  const { unversioned, createdBy, ...latest } = input
  if (unversioned) await putLatestAsset(bucket, latest)
  else await uploadAsset(bucket, { ...latest, createdBy })
  return Date.now() - started
}

export const queueWorkerRoutes = new Hono<WorkerApp>()

  // Complete a claimed job — multipart with image bytes.
  .post('/workers/:id/jobs/:jobId/complete', requireWorkerToken, async (c) => {
    const started = Date.now()
    const workerId = c.get('workerId')
    const jobId = c.req.param('jobId')
    const database = c.get('database')

    const claim = await database
      .select()
      .from(graphicsJobs)
      .where(and(eq(graphicsJobs.id, jobId), eq(graphicsJobs.claimedBy, workerId)))
      .get()
    if (!claim) return c.json({ error: 'job not claimed by this worker' }, 409)
    const claimMs = Date.now() - started

    const refuse = (status: 413 | 422, error: string) => {
      workerLog({
        category: 'queue:complete',
        method: 'POST',
        path: `/workers/${workerId}/jobs/${jobId}/complete`,
        status,
        durationMs: 0,
        metadata: { jobId, workerId, kind: claim.kind, error },
      })
      return c.json({ error }, status)
    }

    const form = await c.req.formData()
    const file = form.get('image')
    if (!(file instanceof File)) return c.json({ error: 'image file is required' }, 400)

    const game = findGame(claim.gameId)
    const jobManifest = game?.assets.graphics?.generateJobs().find((j) => j.id === jobId)
    // The worker's multipart form includes the actual extension since
    // different kinds produce different file types (webp / wav / gif).
    const formExtension = formText(form, 'ext')
    const extension = (
      Text.nonEmpty(formExtension) ??
      Text.nonEmpty(jobManifest?.ext) ??
      'webp'
    ).toLowerCase()

    // Reject anything outside the media allowlist (blocks html/js, and svg but from an svg job).
    const storedContentType = uploadContentTypeOf(extension, claim.kind)
    if (!storedContentType) {
      return c.json({ error: `unsupported upload type: ${extension}` }, 415)
    }
    // Cap size before buffering the whole file into memory / R2.
    if (file.size > MAX_UPLOAD_BYTES) {
      return c.json({ error: 'file too large' }, 413)
    }

    const prompt = formText(form, 'prompt') ?? claim.prompt ?? ''
    const generationMeta = formText(form, 'generationMeta')
    const buffer = await file.arrayBuffer()
    const formMs = Date.now() - started - claimMs
    const refusal = await resultRefusal(claim.kind, extension, generationMeta, buffer)
    if (refusal !== null) return refuse(refusal.status, refusal.error)
    const assetName =
      jobManifest?.assetName ??
      // Default for adhoc multi-modal jobs: group by `kind`.
      `${claim.gameId}/${claim.kind || 'creatures'}/${jobId}`

    const unversioned = UNVERSIONED_ASSET_GAMES.has(claim.gameId)
    const storageMs = await storeResult(c.env, claim.gameId, {
      ...assetPathOf(assetName, claim.gameId, jobId),
      data: buffer,
      contentType: storedContentType,
      ext: extension,
      createdBy: `worker:${workerId}`,
      unversioned,
    })

    const meta = extractGenerationMeta(buffer)
    const generatedAt = new Date().toISOString()

    // The job's completion, its contribution and the worker's freed slot are written together.
    const completed = database
      .update(graphicsJobs)
      .set({
        status: 'done',
        generatedAt,
        completedAt: nowIso(),
        prompt,
        generationMeta: generationMeta ?? (meta ? JSON.stringify(meta) : null),
        updatedAt: nowIso(),
      })
      .where(and(eq(graphicsJobs.id, jobId), eq(graphicsJobs.gameId, claim.gameId)))
    const freed = database
      .update(studioWorkers)
      .set({ currentJobId: null })
      .where(eq(studioWorkers.id, workerId))
    // Counted before the update, so a repeated completion of a done job never counts again.
    const counted = countCompletion(database, { workerId, jobId, gameId: claim.gameId })
    const batchStarted = Date.now()
    await database.batch([counted, completed, freed])
    const batchMs = Date.now() - batchStarted

    // Live-verification jobs (D.3) carry `gameId === '_verification'`
    // and `model === <modelId>`.  On completion, stamp the model row's
    // `liveCheckJson` so the Models panel shows the green "✓ live"
    // badge with a pointer to the sample asset the worker produced.
    if (claim.gameId === VERIFICATION_GAME_ID && claim.model) {
      await writeLiveCheckResult(database, claim.model, {
        ok: true,
        ranAt: generatedAt,
        sampleAssetKey: assetName,
      })
    }

    invalidateJobStore(claim.gameId)

    telemetry.trace('studioQueue', 'job completed', {
      jobId,
      workerId,
      gameId: claim.gameId,
      bytes: buffer.byteLength,
      claimMs,
      formMs,
      storageMs,
      batchMs,
      totalMs: Date.now() - started,
    })
    workerLog({
      category: 'queue:complete',
      method: 'POST',
      path: `/workers/${workerId}/jobs/${jobId}/complete`,
      status: 200,
      durationMs: Date.now() - started,
      metadata: { jobId, workerId, gameId: claim.gameId, storageMs, unversioned },
    })

    // The WS-bound DO doesn't see this multipart upload — nudge it so
    // the same worker gets offered the next queued job immediately, and
    // pass the gameId so the DO can fan a `jobsChanged` event out to the
    // UI (the just-uploaded image surfaces with no manual refresh).
    defer(c, notifyJobCompleted(c.env.WORKER_CONNECTIONS, workerId, claim.gameId))

    return c.json({ ok: true })
  })
