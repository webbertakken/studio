import { decodeAudioJobStatus, type AudioJobStatus } from '../audioJobStatus'
import { Codec, type Decoder } from '../kernel'

/**
 * A sound-effect job as the SFX routes answer it (docs/specs/015-studio/music-and-sfx.md, "Sound
 * effects"): its row, and the version its asset key names.
 */
export type SfxJobRecord = {
  id: string
  game: string
  prompt: string
  duration: number | null
  status: AudioJobStatus
  assetKey: string | null
  audioUrl: string | null
  error: string | null
  createdAt: string
  updatedAt: string
  createdBy: string
  /** A registry `sound` model run on a studio worker; null for ElevenLabs. */
  model: string | null
  /** The latest take's seed (a worker job); null for ElevenLabs. */
  seed: number | null
  /** Whether the latest take loops (a worker job); null for ElevenLabs. */
  loop: boolean | null
  /** The version `assetKey` names; null before the first take. */
  version: number | null
}

const nullableString = Codec.nullable(Codec.string)

/** One job, as `GET /jobs` lists it and `GET /jobs/:id` answers it. */
const decodeSfxJob: Decoder<SfxJobRecord> = Codec.object({
  id: Codec.string,
  game: Codec.string,
  prompt: Codec.string,
  duration: Codec.nullable(Codec.number),
  status: decodeAudioJobStatus,
  assetKey: nullableString,
  audioUrl: nullableString,
  error: nullableString,
  createdAt: Codec.string,
  updatedAt: Codec.string,
  createdBy: Codec.string,
  model: nullableString,
  seed: Codec.nullable(Codec.number),
  loop: Codec.nullable(Codec.boolean),
  version: Codec.nullable(Codec.number),
})

/** `GET /jobs`: a game's sound effect jobs, as the studio stores them. */
export const decodeSfxJobs: Decoder<{ jobs: SfxJobRecord[] }> = Codec.object({
  jobs: Codec.array(decodeSfxJob),
})

/** `GET /jobs/:id`: one job. */
export const decodeSfxJobAnswer: Decoder<{ job: SfxJobRecord }> = Codec.object({
  job: decodeSfxJob,
})

/** `POST /generate`: the made job, by its id and status. */
export const decodeSfxGenerated = Codec.object({ id: Codec.string, status: Codec.string })
