import { decodeAudioJobStatus, type AudioJobStatus } from '../audioJobStatus'
import { Codec, type Decoder } from '../kernel'
import { decodeParameterDefault, type ParameterDefault } from '../types/modelParameters'
import {
  decodeSongMeta,
  decodeSongSettings,
  type SongMeta,
  type SongSettings,
} from '../types/music'

/**
 * A Music job as the Music routes answer it (information-architecture.md, Make: Music): its row, what it was asked with
 * and what the model planned, and the version its asset key names.
 */
export type SongRecord = {
  readonly id: string
  readonly prompt: string
  readonly status: AudioJobStatus
  readonly audioUrl: string | null
  readonly assetKey: string | null
  readonly error: string | null
  readonly createdAt: string
  /** A registry `music` model run on a studio worker; null for Suno. */
  readonly model: string | null
  /** The take's seed (a worker job); null for Suno. */
  readonly seed: number | null
  /** The options it was asked with (a worker job); null for Suno. */
  readonly settings: SongSettings | null
  /** What the model planned, once the take landed (a worker job); null before, and for Suno. */
  readonly plan: SongMeta | null
  /** The version `assetKey` names; null before the take is kept. */
  readonly version: number | null
  /** The maker's title, or three words the studio named it with (a Suno-era song: its description's). */
  readonly title: string
  /** Which take of its request, from 1; null for a request of one. */
  readonly take: number | null
  /** Where its cover is served once drawn; null before, or without one. */
  readonly coverPath: string | null
  /** Whether its cover is still being drawn. */
  readonly coverWaiting: boolean
}

const nullableString = Codec.nullable(Codec.string)

/** One song, as `GET /jobs` lists it. Fields a Suno-era row lacks read as null. */
export const decodeSongRecord: Decoder<SongRecord> = Codec.object({
  id: Codec.string,
  prompt: Codec.string,
  status: decodeAudioJobStatus,
  audioUrl: nullableString,
  assetKey: nullableString,
  error: nullableString,
  createdAt: Codec.string,
  model: Codec.withDefault(nullableString, () => null),
  seed: Codec.withDefault(Codec.nullable(Codec.number), () => null),
  settings: Codec.withDefault(Codec.nullable(decodeSongSettings), () => null),
  plan: Codec.withDefault(Codec.nullable(decodeSongMeta), () => null),
  version: Codec.withDefault(Codec.nullable(Codec.number), () => null),
  title: Codec.withDefault(Codec.string, () => ''),
  take: Codec.withDefault(Codec.nullable(Codec.number), () => null),
  coverPath: Codec.withDefault(nullableString, () => null),
  coverWaiting: Codec.withDefault(Codec.boolean, () => false),
})

/** `GET /jobs`: a project's songs, newest first. */
export const decodeSongRecords: Decoder<{ jobs: SongRecord[] }> = Codec.object({
  jobs: Codec.array(decodeSongRecord),
})

/** `POST /generate` for a worker model: the songs queued, one per variation. */
export const decodeSongsQueued = Codec.object({
  id: Codec.string,
  ids: Codec.withDefault(Codec.array(Codec.string), () => []),
  status: Codec.string,
})

/** `GET /models`: the enabled music models, the longest song each makes, and its parameters with their defaults. */
export type MusicModel = {
  readonly id: string
  readonly displayName: string
  readonly maxSeconds: number
  readonly parameters: ReadonlyArray<ParameterDefault>
}

export const decodeMusicModels: Decoder<{ models: MusicModel[] }> = Codec.object({
  models: Codec.array(
    Codec.object({
      id: Codec.string,
      displayName: Codec.string,
      maxSeconds: Codec.number,
      parameters: Codec.array(decodeParameterDefault),
    }),
  ),
})
