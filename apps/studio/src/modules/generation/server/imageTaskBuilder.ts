/**
 * Helpers that turn a `GraphicsJob` into the JSON-encoded
 * `WorkerImageTaskPayload` that lives on `graphicsJobs.task` and rides
 * the WS offer.  Bakes in the manifest-level defaults the operator
 * has expressed via the studio game (negative prompt, denoise) and
 * resolves the init image URL when the job is i2i.
 *
 * Pure: no D1, no env bindings.  The caller passes the request URL so
 * we can derive the absolute origin for the public asset download
 * route.
 */
import type { GraphicsJob } from '../../../shared/games/types'
import type { WorkerImageTaskPayload } from '../../../shared/types/worker'

/**
 * Build the absolute public download URL for a versioned R2 asset's
 * `latest.<ext>` blob.  The studio mounts the public download route
 * at `GET /graphics/api/assets/<key>/latest.<ext>` (no auth) so the
 * Rust worker can `GET` it directly.
 */
export function buildPublicLatestUrl(
  requestUrl: string,
  assetKey: string,
  extension: string,
): string {
  const origin = new URL(requestUrl).origin
  return `${origin}/graphics/api/assets/${assetKey}/latest.${extension}`
}

/**
 * Compose the image task payload the worker will receive on the
 * offer.  Layers manifest-level defaults (negative prompt, denoise)
 * and resolves the init image URL when `initImageAsset` is set.
 *
 * Returns a fully-formed `WorkerImageTaskPayload` ready to be
 * `JSON.stringify`-ed onto `graphicsJobs.task`.
 */
export function buildImageTask(
  job: GraphicsJob,
  prompt: string,
  requestUrl: string,
): WorkerImageTaskPayload {
  const task: WorkerImageTaskPayload = {
    kind: 'image',
    prompt,
    width: job.defaultWidth ?? 1024,
    height: job.defaultHeight ?? 1024,
    ext: job.ext,
  }
  if (job.defaultNegativePrompt && job.defaultNegativePrompt.length > 0) {
    return { ...task, negativePrompt: job.defaultNegativePrompt, ...maybeI2i(job, requestUrl) }
  }
  return { ...task, ...maybeI2i(job, requestUrl) }
}

/** Pull just the i2i layer (initImageUrl + denoise) out as a partial. */
function maybeI2i(
  job: GraphicsJob,
  requestUrl: string,
): Pick<WorkerImageTaskPayload, 'initImageUrl' | 'denoise'> {
  if (!job.initImageAsset) return {}
  const initImageUrl = buildPublicLatestUrl(requestUrl, job.initImageAsset, job.ext)
  if (typeof job.defaultDenoise === 'number') {
    return { initImageUrl, denoise: job.defaultDenoise }
  }
  return { initImageUrl }
}

/** Convenience: stringify for the D1 `task` column. */
export function buildImageTaskJson(job: GraphicsJob, prompt: string, requestUrl: string): string {
  return JSON.stringify(buildImageTask(job, prompt, requestUrl))
}
