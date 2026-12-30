/**
 * Build the minimal per-kind task payload used by `POST /models/:id/verify`.
 *
 * Goal: produce a tiny, deterministic, fast generation against the
 * model so the operator can confirm "this model actually works" without
 * burning GPU minutes.  Each kind has its own minimal shape:
 *
 *  - image: 2 steps, 256x256, fixed prompt.
 *  - llm:   4-token answer about the studio favicon (vision models only).
 *  - audio_stt: a known short clip URL (synthetic-friendly).
 *  - audio_tts: "verification".
 *  - video:  8-frame clip.
 *  - mesh:   the studio's 512 px icon, at the model's own budget.
 *  - svg:    the studio's 512 px icon drawn greedily, at the model's own budget.
 *  - model_convert: the published drawing guesser, gated on one drawing a word, without references.
 *  - sound:  one second of "verification", seed 0, as WAV.
 *  - music:  ten seconds of a piano phrase, seed 0, as MP3.
 *  - audio_judge: footsteps, heard for steps and for a voice.
 */

import type { WorkerTaskKind, WorkerTaskPayload } from '../../../../shared'
import { unreachable } from '../../../../shared/kernel'
import {
  MODEL_CONVERSION_EXTENSION,
  type WorkerModelConvertTaskPayload,
} from '../../../../shared/types/modelConversion'
import { MUSIC_EXTENSION } from '../../../../shared/types/music'
import { SOUND_EXTENSION } from '../../../../shared/types/sound'
import { SVG_EXTENSION } from '../../../../shared/types/svgDrawing'

type VerificationTask = {
  taskJson: string
  ext: string
  vramGbEstimate: number
}

/**
 * The conversion a `model_convert` model proves itself on: a published drawing classifier
 * (docs/specs/015-studio/model-conversion.md), pinned to its commit, scored on one drawing a
 * word (345 range reads) so the check stays a few minutes of CPU.
 */
const VERIFICATION_CONVERSION: WorkerModelConvertTaskPayload = {
  kind: 'model_convert',
  source: 'hf:zarqankhn/quickdraw-345-tflite@f978d83cfc41fa3c76435a4c96417e055220c735',
  file: 'quickdraw_model_int8.tflite',
  labels: 'labels.txt',
  converter: 'tf2onnx',
  opset: 13,
  gateSet: { dataset: 'quickdraw-raw', drawingsPerWord: 1, seed: 1 },
  recipe: 'quickdraw-issue-19',
  polarities: ['inkOnDark', 'darkOnLight'],
  referenceCount: 0,
}

/** A public recording of footsteps: what a transcriber and a judge are tried on. */
const TEST_CLIP_URL = 'https://upload.wikimedia.org/wikipedia/commons/4/49/Walking_steps.wav'

/**
 * `origin` is the studio's own: an `llm` model is a vision-language model (text-only ones are
 * forbidden, models-and-profiles.md), so its ping reads the studio's public favicon.
 */
export function buildVerificationTask(
  kind: WorkerTaskKind,
  modelId: string,
  origin: string,
): VerificationTask {
  switch (kind) {
    case 'image': {
      const task: WorkerTaskPayload = {
        kind: 'image',
        prompt: `studio verification of ${modelId}`,
        width: 256,
        height: 256,
        steps: 2,
        ext: 'webp',
      }
      return { taskJson: JSON.stringify(task), ext: 'webp', vramGbEstimate: 4 }
    }
    case 'llm': {
      const task: WorkerTaskPayload = {
        kind: 'llm',
        messages: [{ role: 'user', content: 'What colour is this icon? One word.' }],
        maxTokens: 4,
        temperature: 0,
        images: [`${origin}/favicon-32.png`],
      }
      return { taskJson: JSON.stringify(task), ext: 'json', vramGbEstimate: 4 }
    }
    case 'audio_stt': {
      const task: WorkerTaskPayload = {
        kind: 'audio_stt',
        inputUrl: TEST_CLIP_URL,
        language: 'en',
      }
      return { taskJson: JSON.stringify(task), ext: 'json', vramGbEstimate: 2 }
    }
    case 'audio_tts': {
      const task: WorkerTaskPayload = {
        kind: 'audio_tts',
        text: 'verification',
        voice: 'default',
        ext: 'wav',
      }
      return { taskJson: JSON.stringify(task), ext: 'wav', vramGbEstimate: 2 }
    }
    case 'video': {
      const task: WorkerTaskPayload = {
        kind: 'video',
        prompt: `studio verification of ${modelId}`,
        seconds: 0.5,
        width: 256,
        height: 256,
        fps: 16,
        ext: 'webp',
      }
      return { taskJson: JSON.stringify(task), ext: 'webp', vramGbEstimate: 6 }
    }
    case 'mesh': {
      const task: WorkerTaskPayload = {
        kind: 'mesh',
        imageUrl: `${origin}/favicon-512.png`,
        seed: 1,
        ext: 'glb',
      }
      return { taskJson: JSON.stringify(task), ext: 'glb', vramGbEstimate: 0 }
    }
    case 'svg': {
      const task: WorkerTaskPayload = {
        kind: 'svg',
        imageUrl: `${origin}/favicon-512.png`,
        ext: SVG_EXTENSION,
      }
      return { taskJson: JSON.stringify(task), ext: SVG_EXTENSION, vramGbEstimate: 0 }
    }
    case 'model_convert': {
      const task: WorkerTaskPayload = VERIFICATION_CONVERSION
      return { taskJson: JSON.stringify(task), ext: MODEL_CONVERSION_EXTENSION, vramGbEstimate: 0 }
    }
    case 'sound': {
      const task: WorkerTaskPayload = {
        kind: 'sound',
        prompt: 'verification',
        seconds: 1,
        seed: 0,
        ext: SOUND_EXTENSION,
      }
      return { taskJson: JSON.stringify(task), ext: SOUND_EXTENSION, vramGbEstimate: 0 }
    }
    case 'music': {
      const task: WorkerTaskPayload = {
        kind: 'music',
        caption: 'verification: a short solo piano phrase, instrumental',
        duration: 10,
        seed: 0,
        ext: MUSIC_EXTENSION,
      }
      return { taskJson: JSON.stringify(task), ext: MUSIC_EXTENSION, vramGbEstimate: 0 }
    }
    case 'audio_judge': {
      const task: WorkerTaskPayload = {
        kind: 'audio_judge',
        subject: 'sound',
        brief: 'Somebody walks by.',
        questions: [
          { id: 'steps', ask: 'Are there footsteps?', wants: 'yes' },
          { id: 'voice', ask: 'Is there a voice?', wants: 'no' },
        ],
        captions: ['footsteps on a hard floor'],
        takes: [{ id: 'steps', url: TEST_CLIP_URL }],
        notes: 1,
      }
      return { taskJson: JSON.stringify(task), ext: 'json', vramGbEstimate: 0 }
    }
    default:
      return unreachable(kind)
  }
}
