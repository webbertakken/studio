/**
 * What the Playground's picture runs share (docs/specs/015-studio/playground.md, "3D" and "SVG"): a picture
 * uploaded and checked, one worker job queued with it as the run input, and the run settled from its job when
 * it is read.
 */

import { PictureFormat, PictureSize } from '../../../../shared/kernel'
import type { WorkerTaskPayload } from '../../../../shared/types/worker'

/** The largest picture a run takes, as every Playground upload. */
const PICTURE_RUN_MAX_BYTES = 8 * 1024 * 1024

/** A run's job as the queue holds it. */
export type PictureRunJob = {
  readonly status: string
  readonly lastError: string | null
}

/** A run kind's dependencies as the Worker builds them per request. */
export type PictureRunDependencies = {
  /** The enabled registered models of the run's kind, by display name. */
  readonly models: () => Promise<
    ReadonlyArray<{ readonly id: string; readonly displayName: string }>
  >
  readonly enqueue: (input: {
    readonly jobId: string
    readonly gameId: string
    readonly model: string
    readonly prompt: string
    readonly task: WorkerTaskPayload
  }) => Promise<void>
  readonly readJob: (jobId: string) => Promise<PictureRunJob | null>
  /** Store a run's picture where its worker fetches it (the run-input route). */
  readonly putInput: (key: string, bytes: Uint8Array, contentType: string) => Promise<void>
  /** The studio's own origin, for the input URL a worker fetches. */
  readonly origin: string
}

/** How a pending run ends, read from its job. */
export type PictureRunOutcome = {
  readonly status: 'done' | 'failed'
  readonly error: string | null
  readonly assetKey: string | null
}

export const PictureRunOutcome = {
  /** The outcome of a run whose result lands at `assetKey`, or null while its job is in flight. */
  of: (job: PictureRunJob | null, assetKey: string): PictureRunOutcome | null => {
    if (!job) return { status: 'failed', error: 'the job is unknown', assetKey: null }
    if (job.status === 'failed') {
      return { status: 'failed', error: job.lastError ?? 'the worker failed', assetKey: null }
    }
    return job.status === 'done' ? { status: 'done', error: null, assetKey } : null
  },
} as const

/** An uploaded picture, checked, or why it is refused. */
export type UploadedPicture =
  | { readonly ok: true; readonly bytes: Uint8Array; readonly format: PictureFormat }
  | { readonly ok: false; readonly status: 400 | 413 | 422; readonly error: string }

/** The picture in a run's `file` field: present, at most 8 MiB, a readable PNG, JPEG or WebP. */
export const uploadedPicture = async (
  file: FormDataEntryValue | null,
): Promise<UploadedPicture> => {
  if (!(file instanceof File))
    return { ok: false, status: 400, error: 'a picture file is required' }
  if (file.size > PICTURE_RUN_MAX_BYTES) {
    return { ok: false, status: 413, error: 'the picture is over 8 MiB' }
  }
  const bytes = new Uint8Array(await file.arrayBuffer())
  const format = PictureFormat.sniff(bytes)
  if (!format || !PictureSize.ofHeader(bytes)) {
    return { ok: false, status: 422, error: 'the picture is not a readable PNG, JPEG or WebP' }
  }
  return { ok: true, bytes, format }
}
