/**
 * Worker-facing queue routes (mounted under worker-token auth):
 *   POST /workers/:id/jobs/:jobId/complete     — multipart image upload (only path
 *                                                that still flows over HTTP — R2
 *                                                multipart doesn't fit cleanly into
 *                                                WS frames).  All other worker-side
 *                                                traffic flows over the WS owned by
 *                                                the WorkerConnections DO.
 */

import { and, eq } from 'drizzle-orm'
import { Hono } from 'hono'
import { graphicsJobs, studioWorkers } from '../../../../server/db/graphicsSchema'
import { defer } from '../../../../server/shared/defer'
import { formText } from '../../../../server/shared/formText'
import { uploadAsset } from '../../../../server/storage'
import type { IncomingAsset } from '../../../../server/storage/admitAsset'
import { AssetFolder } from '../../../../server/storage/assetFolder'
import { AssetMedia } from '../../../../server/storage/assetMedia'
import { putLatestAsset } from '../../../../server/storage/putLatestAsset'
import { UNVERSIONED_ASSET_GAMES, WARM_UP_GAME_ID } from '../../../../shared/brainstorm/limits'
import { describeDecodeFailure, Json } from '../../../../shared/kernel'
import { sha256Hex, Text } from '../../../../shared/kernel'
import { telemetry } from '../../../../shared/telemetry'
import {
  ConversionReportCheck,
  decodeConversionReport,
  ModelConversionLimits,
} from '../../../../shared/types/modelConversion'
import { Castings } from '../../../audition/server/castings/castings'
import { Posters } from '../../../library/server/posters'
import { countCompletion } from '../contribution'
import { workerLog } from '../logging'
import { extractGenerationMeta } from '../pngMetadata'
import type { WorkerApp } from '../types'
import { VERIFICATION_GAME_ID, writeLiveCheckResult } from '../verification/liveCheck'
import { requireWorkerToken } from '../workerAuth'
import { notifyJobCompleted } from '../WorkerConnections/doClient'
import { nowIso } from './timestamps'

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
 * Store a finished job's file; answers how long the storage took. A game whose assets are made
 * once (Brainstorming) stores one `latest` object with one put; every other game keeps its
 * versions (generation-queue.md, "Completion").
 */
async function storeResult(
  bucket: R2Bucket,
  gameId: string,
  input: IncomingAsset & { readonly createdBy: string; readonly unversioned: boolean },
): Promise<number> {
  // A warm-up only loads the model on the worker; its picture is dropped (brainstorming.md, Speed).
  if (gameId === WARM_UP_GAME_ID) return 0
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

    const refuse = (status: 400 | 413 | 415 | 422, error: string) => {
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

    // The worker's multipart form includes the actual extension since
    // different kinds produce different file types (webp / wav / gif).
    const formExtension = formText(form, 'ext')
    const extension = (Text.nonEmpty(formExtension) ?? 'webp').toLowerCase()

    // Cap size before buffering the whole file into memory / R2.
    if (file.size > MAX_UPLOAD_BYTES) return refuse(413, 'file too large')

    const prompt = formText(form, 'prompt') ?? claim.prompt ?? ''
    const generationMeta = formText(form, 'generationMeta')
    const buffer = await file.arrayBuffer()
    const formMs = Date.now() - started - claimMs
    // A job is filed by its project and kind.
    const result: IncomingAsset = {
      game: claim.gameId,
      type: claim.kind || 'creatures',
      name: jobId,
      ext: extension,
      data: buffer,
    }
    const pathRefusal = AssetFolder.refusal(result)
    if (pathRefusal !== null) return refuse(400, pathRefusal)
    const contentType = AssetMedia.contentTypeOf(result)
    if (!contentType.ok) return refuse(415, contentType.violation)
    const refusal = await generationMetaRefusal(claim.kind, generationMeta, buffer)
    if (refusal !== null) return refuse(refusal.status, refusal.error)
    const assetName = `${result.game}/${result.type}/${result.name}`

    const unversioned = UNVERSIONED_ASSET_GAMES.has(claim.gameId)
    const storageMs = await storeResult(c.env.STUDIO_ASSETS, claim.gameId, {
      ...result,
      createdBy: `worker:${workerId}`,
      unversioned,
    })

    // An app may make an asset again under its name. Dropped before the job reads as done: until then the Library does
    // not list it, so no browser gives the old picture back.
    if (!unversioned) await Posters.forget(c.env, assetName)

    const meta = extractGenerationMeta(buffer)
    const generatedAt = new Date().toISOString()

    // The job's completion, its contribution and the worker's freed slot are written together.
    const completed = database
      .update(graphicsJobs)
      .set({
        status: 'done',
        generatedAt,
        completedAt: nowIso(),
        resultExt: claim.gameId === WARM_UP_GAME_ID ? null : extension,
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

    telemetry.trace('queue', 'job completed', {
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
    defer(
      c,
      notifyJobCompleted(c.env.WORKER_CONNECTIONS, { workerId, jobId, gameId: claim.gameId }),
    )
    defer(c, Castings.jobEnded(c.env, jobId))

    return c.json({ ok: true })
  })
