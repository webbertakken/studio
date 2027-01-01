// Make's Sound and Music calls (information-architecture.md, Make): the Playground project's sounds and
// songs, made from words, and where each plays from.
import { callDecoded, jsonBody } from '../../../client/api'
import { Codec } from '../../../shared/kernel'
import {
  decodeMusicModels,
  decodeSongRecords,
  decodeSongsQueued,
  type SongRecord,
} from '../../../shared/music/songs'
import { decodeSfxGenerated, decodeSfxJobs, type SfxJobRecord } from '../../../shared/sfx/jobs'
import { PLAYGROUND_PROJECT_ID } from '../../../shared/types/playground'
import { setParameterDefault } from '../../generation/client/generationApi'
import { drawSongPicture } from '../../library/client/DrawSongPicture'

const project = PLAYGROUND_PROJECT_ID

/** A sound's length in seconds: 0.5 to 30, 2 unless the maker says otherwise. */
export const SOUND_SECONDS = { min: 0.5, max: 30, default: 2 } as const

/** A song as Make shows it: its words, state, where it plays from once kept, and for a worker song its plan. */
export type Song = SongRecord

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
  const result = await callDecoded(`/music/jobs?project=${project}`, decodeSongRecords)
  if (!result.ok) throw new Error(result.error.error)
  return result.value.jobs
}

/** The music models the studio's workers can run; none leaves Music to Suno. */
export const loadMusicModels = async () => {
  const result = await callDecoded('/music/models', decodeMusicModels)
  if (!result.ok) throw new Error(result.error.error)
  return result.value.models
}

export const audioApi = {
  makeSound: (prompt: string, seconds: number) =>
    callDecoded('/sfx/generate', decodeSfxGenerated, {
      method: 'POST',
      ...jsonBody({ project, prompt, duration: seconds }),
    }),
  /** Suno's song: words and Instrumental. */
  makeSong: (prompt: string, instrumental: boolean) =>
    callDecoded('/music/generate', decodePoll, {
      method: 'POST',
      ...jsonBody({ project, prompt, makeInstrumental: instrumental }),
    }),
  /** A music model's songs: one per variation, every option set in `body` (`SongDraft.request`). */
  composeSongs: (body: Record<string, unknown>) =>
    callDecoded('/music/generate', decodeSongsQueued, {
      method: 'POST',
      ...jsonBody({ project, ...body }),
    }),
  /** Ask how a running song is doing; the row follows. */
  pollSong: (id: string) => callDecoded(`/music/jobs/${id}/poll`, decodePoll, { method: 'POST' }),
  /** Keep `value` as a music model's default of parameter `key` for the team; null returns to the model's own. */
  setParameterDefault,
  /** Draw a picture for a song that has none. */
  drawPicture: drawSongPicture,
  /** Keep a landed Suno song in the studio's storage (the provider's link expires). */
  keepSong: (id: string) => callDecoded(`/music/jobs/${id}/save`, decodeKept, { method: 'POST' }),
} as const

export type AudioApi = typeof audioApi
