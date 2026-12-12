import { Codec, type Decoder } from './kernel'

/**
 * How far a music or sound-effect job got (docs/specs/015-studio/music-and-sfx.md): one set of
 * statuses for both, read by one decoder.
 */
export const AUDIO_JOB_STATUSES = ['pending', 'processing', 'done', 'failed'] as const

export type AudioJobStatus = (typeof AUDIO_JOB_STATUSES)[number]

export const decodeAudioJobStatus: Decoder<AudioJobStatus> = Codec.oneOf(AUDIO_JOB_STATUSES)
