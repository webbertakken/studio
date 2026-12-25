import type { WorkerTaskPayload } from '../../../shared'
import { MusicLimits, musicSecondsRefusal } from '../../../shared/types/music'
import { SoundLimits, soundSecondsRefusal } from '../../../shared/types/sound'
import { StartSound } from './startSound'

/**
 * The most a job may ask (docs/specs/009-generation/generation-queue.md, "The most a job may ask"): a machine reserves
 * memory by a task's own numbers, and refuses what no machine makes. It is refused here first, with the same ends as
 * the worker's (its docs/runtime/job-inputs.md, "The most a task may ask").
 */

/** Longest side of a picture or a video, in pixels: an 8K picture fits. */
const MAX_SIDE = 8_192
/** Longest video, in seconds. */
const MAX_VIDEO_SECONDS = 60
/** Most characters said in one speech job: about a quarter of an hour aloud. */
const MAX_SPOKEN_CHARS = 10_000

type Sides = { readonly width?: number; readonly height?: number }

const sidesRefusal = ({ width = 0, height = 0 }: Sides): string | null =>
  Math.max(width, height) > MAX_SIDE
    ? `a side is at most ${MAX_SIDE} pixels, not ${width}x${height}`
    : null

const lengthRefusal = (seconds: number): string | null =>
  seconds > MAX_VIDEO_SECONDS
    ? `a video lasts at most ${MAX_VIDEO_SECONDS} seconds, not ${seconds}`
    : null

const spokenRefusal = (text: string): string | null =>
  text.length > MAX_SPOKEN_CHARS
    ? `at most ${MAX_SPOKEN_CHARS} characters are said in one job, not ${text.length}`
    : null

const soundRefusal = (
  task: Extract<WorkerTaskPayload, { kind: 'sound' }>,
  maxSeconds: number = SoundLimits.maxSeconds,
): string | null =>
  StartSound.refusalIn(task) ??
  (task.seconds === undefined
    ? null
    : soundSecondsRefusal(task.seconds, Math.min(maxSeconds, SoundLimits.maxSeconds)))

const songRefusal = (
  { duration }: Extract<WorkerTaskPayload, { kind: 'music' }>,
  maxSeconds: number = MusicLimits.maxSeconds,
): string | null =>
  duration === undefined
    ? null
    : musicSecondsRefusal(duration, Math.min(maxSeconds, MusicLimits.maxSeconds))

export const TaskSizes = {
  /** Why `task` asks more than a machine makes, with a model of `maxSeconds` when it names one; null when it does not. */
  refusal: (task: WorkerTaskPayload, maxSeconds: number | undefined): string | null => {
    switch (task.kind) {
      case 'image':
        return sidesRefusal(task)
      case 'video':
        return sidesRefusal(task) ?? lengthRefusal(task.seconds ?? 0)
      case 'audio_tts':
        return spokenRefusal(task.text)
      case 'sound':
        return soundRefusal(task, maxSeconds)
      case 'music':
        return songRefusal(task, maxSeconds)
      default:
        return null
    }
  },
} as const
