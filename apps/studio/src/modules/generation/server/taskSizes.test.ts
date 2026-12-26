// Rules: generation-queue.md, "The most a job may ask".
import { describe, expect, it } from 'vitest'
import type { WorkerTaskPayload } from '../../../shared'
import { TaskSizes } from './taskSizes'

const refusalOf = (task: WorkerTaskPayload, maxSeconds?: number) =>
  TaskSizes.refusal(task, maxSeconds)

const picture = { kind: 'image', prompt: 'a boat' } as const
const film = { kind: 'video', prompt: 'a boat', seconds: 5, width: 512, height: 512 } as const
const sound = { kind: 'sound', prompt: 'a rope lands' } as const
const song = { kind: 'music', caption: 'a shanty' } as const

describe('what a job may ask', () => {
  it.each<[string, WorkerTaskPayload, number?]>([
    ['a picture without a size', picture],
    ['an 8K picture', { ...picture, width: 7_680, height: 4_320 }],
    ['a minute of film', { ...film, seconds: 60 }],
    ['ten thousand spoken characters', { kind: 'audio_tts', text: 'a'.repeat(10_000) }],
    ["a sound as long as its model's longest", { ...sound, seconds: 60 }, 60],
    ['a sound of no said length', sound, 60],
    ["a song as long as its model's longest", { ...song, duration: 240 }, 240],
    ['a song of no said length', song, 240],
    ['speech to write down', { kind: 'audio_stt', inputUrl: 'https://studio.test/a.wav' }],
  ])('%s', (_what, task, maxSeconds) => {
    expect(refusalOf(task, maxSeconds)).toBeNull()
  })

  it.each<[string, WorkerTaskPayload, number | undefined, string]>([
    ['a wide picture', { ...picture, width: 8_193 }, undefined, '8192 pixels'],
    ['a high picture', { ...picture, height: 1e9 }, undefined, '8192 pixels'],
    ['a wide film', { ...film, width: 8_193 }, undefined, '8192 pixels'],
    ['a long film', { ...film, seconds: 61 }, undefined, '60 seconds'],
    ['a book read aloud', { kind: 'audio_tts', text: 'a'.repeat(10_001) }, undefined, '10000'],
    ["a sound past its model's longest", { ...sound, seconds: 61 }, 60, '60 seconds'],
    [
      'a sound from a file that holds none',
      { ...sound, initAudioUrl: 'data:audio/wav;base64,UklGRg==' },
      60,
      'initAudioUrl',
    ],
    ['a sound past every model', { ...sound, seconds: 121 }, undefined, '120 seconds'],
    ["a song past its model's longest", { ...song, duration: 241 }, 240, '240 seconds'],
    ['a song past every model', { ...song, duration: 601 }, undefined, '600 seconds'],
  ])('not %s', (_what, task, maxSeconds, why) => {
    expect(refusalOf(task, maxSeconds)).toContain(why)
  })
})
