// Make's Sound and Music calls (information-architecture.md, Make): the Playground project's sounds and
// songs, made from words, and where each plays from.
import { callDecoded, jsonBody } from '../../../client/api'
import { decodeAudioJobStatus, type AudioJobStatus } from '../../../shared/audioJobStatus'
import { Codec, type Decoder } from '../../../shared/kernel'
import { decodeSfxGenerated, decodeSfxJobs, type SfxJobRecord } from '../../../shared/sfx/jobs'
import { PLAYGROUND_PROJECT_ID } from '../../../shared/types/playground'

const project = PLAYGROUND_PROJECT_ID

/** A song as Make shows it: its words, state and where it plays from once kept. */
export type Song = {
  readonly id: string
  readonly prompt: string
  readonly status: AudioJobStatus
  readonly audioUrl: string | null
  readonly assetKey: string | null
  readonly error: string | null
  readonly createdAt: string
}

const nullableString = Codec.nullable(Codec.string)

const decodeSong: Decoder<Song> = Codec.object({
  id: Codec.string,
  prompt: Codec.string,
  status: decodeAudioJobStatus,
  audioUrl: nullableString,
  assetKey: nullableString,
  error: nullableString,
  createdAt: Codec.string,
})

const decodeSongs = Codec.object({ jobs: Codec.array(decodeSong) })
const decodePoll = Codec.object({ status: Codec.string })
const decodeKept = Codec.object({ assetKey: Codec.string })

/** Where a kept file plays from, through the module that stored it. */
export const audioPathOf = (module: 'sfx' | 'music', assetKey: string): string =>
  `/api/v1/${module}/assets/${assetKey}`

/** Where a sound plays from, once it has a take. */
export const soundPathOf = (sound: SfxJobRecord): string | null =>
  sound.assetKey ? audioPathOf('sfx', sound.assetKey) : null

/** Where a song plays from: the studio's copy once kept, else nowhere yet. */
export const songPathOf = (song: Song): string | null =>
  song.assetKey ? audioPathOf('music', song.assetKey) : null

export const loadSounds = async () => {
  const result = await callDecoded(`/sfx/jobs?project=${project}`, decodeSfxJobs)
  if (!result.ok) throw new Error(result.error.error)
  return result.value.jobs
}

export const loadSongs = async () => {
  const result = await callDecoded(`/music/jobs?project=${project}`, decodeSongs)
  if (!result.ok) throw new Error(result.error.error)
  return result.value.jobs
}

export const audioApi = {
  makeSound: (prompt: string, seconds: number) =>
    callDecoded('/sfx/generate', decodeSfxGenerated, {
      method: 'POST',
      ...jsonBody({ project, prompt, duration: seconds }),
    }),
  makeSong: (prompt: string, instrumental: boolean) =>
    callDecoded('/music/generate', decodePoll, {
      method: 'POST',
      ...jsonBody({ project, prompt, makeInstrumental: instrumental }),
    }),
  /** Ask the provider how a running song is doing; the row follows. */
  pollSong: (id: string) => callDecoded(`/music/jobs/${id}/poll`, decodePoll, { method: 'POST' }),
  /** Keep a landed song in the studio's storage (the provider's link expires). */
  keepSong: (id: string) => callDecoded(`/music/jobs/${id}/save`, decodeKept, { method: 'POST' }),
} as const

export type AudioApi = typeof audioApi
