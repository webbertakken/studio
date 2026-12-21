/**
 * The stage a job is in (docs/specs/009-generation/worker-pool.md, "Stage progress"): what its worker last named,
 * kept on the job with the time it arrived and read only while the job is claimed.
 */
import { Codec, type Decoder, isPlainObject, isWholeNumber, Json } from '../kernel'

/** The stage a worker names: `stage`, number `step` of `steps`, counted from 1. */
export type JobStage = {
  readonly stage: string
  readonly step: number
  readonly steps: number
}

/** A job's stage as the studio keeps it: `at` is when its worker named it (ISO). */
export type JobProgress = JobStage & { readonly at: string }

const STAGE_NAME_MAX_LENGTH = 40
const MAX_STAGES = 20

/** A frame's `stage`, `step` and `steps` when they are well formed, else null. */
const stageOf = (value: unknown): JobStage | null => {
  if (!isPlainObject(value)) return null
  const { stage, step, steps } = value
  if (typeof stage !== 'string' || stage === '' || stage.length > STAGE_NAME_MAX_LENGTH) return null
  if (!isWholeNumber(steps, 1, MAX_STAGES) || !isWholeNumber(step, 1, steps)) return null
  return { stage, step, steps }
}

const decode: Decoder<JobProgress> = Codec.object({
  stage: Codec.string,
  step: Codec.number,
  steps: Codec.number,
  at: Codec.string,
})

export const JobProgress = {
  stageOf,
  decode,
  /** A stage as a list says it: `Refine, 2 of 3`. */
  words: (stage: JobStage): string =>
    `${stage.stage.charAt(0).toUpperCase()}${stage.stage.slice(1)}, ${stage.step} of ${stage.steps}`,
  /** What a job's row keeps for `stage`, named at `at`. */
  stored: (stage: JobStage, at: string): string => JSON.stringify({ ...stage, at }),
  /** The stage of a job in `status`, from what its row keeps: only a claimed job is in one. */
  read: (status: string, progressJson: string | null): JobProgress | null => {
    if (status !== 'claimed' || progressJson === null) return null
    const decoded = Json.decode(progressJson, decode)
    return decoded.ok ? decoded.value : null
  },
} as const
