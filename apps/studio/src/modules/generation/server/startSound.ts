import { AssetMedia } from '../../../server/storage/assetMedia'
import type { WorkerTaskPayload } from '../../../shared'
import { bytesFromBase64, WavHeader } from '../../../shared/kernel'
import { SoundLimits } from '../../../shared/types/sound'
import { RunInputs } from './roles/runInputs'

/**
 * The sound another one is varied from (docs/specs/009-generation/models-and-profiles.md, "Sound model"): one of this
 * studio by its address, or a WAV that comes with the request, which is kept as a private input of its job.
 */

const INLINE = 'data:audio/wav;base64,'
const NOT_INLINE = `initAudioUrl must be a sound of this studio, or a WAV written as ${INLINE}...`

const bytesIn = (inline: string): Uint8Array<ArrayBuffer> | null =>
  inline.startsWith(INLINE) ? bytesFromBase64(inline.slice(INLINE.length)) : null

/** How many bytes it holds, told without reading them. */
const sizeOf = (inline: string): number =>
  Math.floor((inline.slice(INLINE.length).replace(/=+$/, '').length * 3) / 4)

const isInline = (address: string): boolean => address.startsWith('data:')

const inlineRefusal = (inline: string): string | null => {
  if (sizeOf(inline) > SoundLimits.maxStartBytes)
    return `initAudioUrl may be a WAV of ${SoundLimits.maxStartBytes} bytes at most`
  const bytes = bytesIn(inline)
  if (
    bytes === null ||
    !AssetMedia.contentTypeOf({ type: 'sound', ext: 'wav', data: bytes.buffer }).ok
  )
    return NOT_INLINE
  const header = WavHeader.read(bytes)
  if (header === null) return NOT_INLINE
  const refusal = WavHeader.refusal(header, bytes.length)
  return refusal === null ? null : `initAudioUrl is no sound a machine reads: ${refusal}`
}

/** A job, and the origin its worker finds the studio at. */
type Job = { readonly id: string; readonly game: string; readonly origin: string }

/** Where the worker of `job` fetches the sound: a sound that came with the request is stored for it first. */
const addressFor = async (bucket: R2Bucket, job: Job, address: string): Promise<string> => {
  const bytes = isInline(address) ? bytesIn(address) : null
  if (bytes === null) return address
  const place = RunInputs.place(job.origin, { gameId: job.game, runId: job.id }, 'sound')
  await bucket.put(place.storageKey, bytes, { httpMetadata: { contentType: 'audio/wav' } })
  return place.url
}

export const StartSound = {
  /** The address as a job may hold it, from what a request asked `here`, or why it is refused. */
  read: (
    asked: string,
    here: string,
  ): { readonly address: string } | { readonly refusal: string } => {
    if (isInline(asked)) {
      const refusal = inlineRefusal(asked)
      return refusal === null ? { address: asked } : { refusal }
    }
    const url = URL.parse(asked, here)
    return url?.origin === new URL(here).origin ? { address: url.href } : { refusal: NOT_INLINE }
  },

  addressFor,

  /** Why the sound that comes with `task` is refused; null when none comes with it, or it may. */
  refusalIn: (task: WorkerTaskPayload): string | null =>
    task.kind === 'sound' && task.initAudioUrl !== undefined && isInline(task.initAudioUrl)
      ? inlineRefusal(task.initAudioUrl)
      : null,

  /** `task` as the queue keeps it: a sound that came with it is stored, and named by its address. */
  storedIn: async (
    bucket: R2Bucket,
    job: Job,
    task: WorkerTaskPayload,
  ): Promise<WorkerTaskPayload> =>
    task.kind === 'sound' && task.initAudioUrl !== undefined
      ? { ...task, initAudioUrl: await addressFor(bucket, job, task.initAudioUrl) }
      : task,
} as const
