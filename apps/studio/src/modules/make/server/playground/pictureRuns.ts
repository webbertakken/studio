/**
 * What the Playground's picture runs share (docs/specs/015-studio/playground.md, "3D" and "SVG"): a picture
 * uploaded and checked, one worker job queued with it as the run input, and the run settled from its job when
 * it is read.
 */

import { PictureFormat, PictureSize } from '../../../../shared/kernel'
import type { JobProgress } from '../../../../shared/types/jobProgress'
import type { ParameterDefault } from '../../../../shared/types/modelParameters'
import type { WorkerTaskPayload } from '../../../../shared/types/worker'

/** The largest picture a run takes, as every Playground upload. */
const PICTURE_RUN_MAX_BYTES = 8 * 1024 * 1024

/** A run's job as the queue holds it. */
export type PictureRunJob = {
  readonly status: string
  readonly lastError: string | null
  /** When a machine took it (ISO); absent or null while it waits for one. */
  readonly startedAt?: string | null
  /** The stage its worker last named, while a machine runs it (generation-queue.md, "A job's stage"). */
  readonly progress?: JobProgress | null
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
  /** A model's parameters with the caller's defaults (models-and-profiles.md, "Parameters"); none for an unknown one. */
  readonly parameters: (modelId: string) => Promise<ReadonlyArray<ParameterDefault>>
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
  /**
   * What a stored run becomes from its job, or null when it stays: a done run stays done; a pending one settles once
   * its job ends; a failed one follows its job when the job is queued again (Jobs, Run again), pending while it runs.
   */
  follow: (
    stored: 'pending' | 'done' | 'failed',
    job: PictureRunJob | null,
    assetKey: string,
  ): PictureRunChange | null => {
    if (stored === 'done') return null
    if (stored === 'pending') return PictureRunOutcome.of(job, assetKey)
    if (!job || job.status === 'failed') return null
    return PictureRunOutcome.of(job, assetKey) ?? { status: 'pending', error: null, assetKey: null }
  },
} as const

/** A stored run's next state: an outcome, or pending again while a failed run's job runs anew. */
export type PictureRunChange =
  | PictureRunOutcome
  | { readonly status: 'pending'; readonly error: null; readonly assetKey: null }

/** An uploaded picture, checked, or why it is refused. */
export type UploadedPicture =
  | { readonly ok: true; readonly bytes: Uint8Array; readonly format: PictureFormat }
  | { readonly ok: false; readonly status: 400 | 413 | 422; readonly error: string }

/** The picture in a run's `file` field: present, at most 8 MiB, a readable PNG, JPEG or WebP. */
export const uploadedPicture = async (file: File | string | null): Promise<UploadedPicture> => {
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
