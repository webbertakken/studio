import { execFileSync } from 'node:child_process'
import { readFileSync } from 'node:fs'
import { Agent, request } from 'node:http'
import { join } from 'node:path'
import { z } from 'zod'
import { decodeAudioJudgeResult } from '../../src/shared/types/audioJudge.ts'
import { type WholeResult, wholeResult } from './answers.ts'
import type { Unit, Variant } from './hearings.ts'
import type { Asked, Judge } from './matter.ts'

/** A worker's own API (`POST /judge`), found as its other clients find it: by the address it writes beside its config. */

const localApi = z.object({ url: z.string(), token: z.string() })

/** ffmpeg's filter for each change of a take. */
const CHANGE: Readonly<Record<Variant, string | null>> = {
  plain: null,
  again: null,
  louder: 'volume=6dB',
  softer: 'volume=-6dB',
  padded: 'apad=pad_dur=0.5',
}

const bytesOf = (folder: string, { file, variant }: Unit) => {
  const path = join(folder, file)
  const change = CHANGE[variant]
  if (change === null) return readFileSync(path)
  return execFileSync(
    'ffmpeg',
    // 32-bit floats, so that a louder take does not clip.
    ['-v', 'error', '-i', path, '-af', change, '-c:a', 'pcm_f32le', '-f', 'wav', '-'],
    { maxBuffer: 512 * 1024 * 1024 },
  )
}

const agent = new Agent({ keepAlive: false })

/** `fetch` gives an answer up after five minutes; a first hearing may download a model. */
const post = (
  url: string,
  token: string,
  body: Uint8Array,
): Promise<{ status: number; text: string }> =>
  new Promise((resolve, reject) => {
    const sent = request(
      url,
      {
        method: 'POST',
        agent,
        headers: {
          authorization: `Bearer ${token}`,
          'content-type': 'application/json',
          'content-length': body.byteLength,
        },
      },
      (response) => {
        let text = ''
        response.setEncoding('utf8')
        response.on('data', (part: string) => {
          text += part
        })
        response.on('error', reject)
        response.on('end', () => {
          resolve({ status: response.statusCode ?? 0, text })
        })
      },
    )
    sent.on('error', reject)
    sent.end(body)
  })

export type Hearing = {
  readonly judge: Judge
  readonly asked: Asked
  readonly units: readonly Unit[]
}

export const askWorker = async (
  { folder, workerFolder }: { readonly folder: string; readonly workerFolder: string },
  { judge, asked, units, notes = 0 }: Hearing & { readonly notes?: number },
): Promise<WholeResult> => {
  const api = localApi.parse(JSON.parse(readFileSync(join(workerFolder, 'local-api.json'), 'utf8')))
  const hearing = JSON.stringify({
    model: judge.model,
    subject: asked.task,
    brief: asked.brief.slice(0, 4_000),
    questions: asked.questions,
    captions: asked.captions,
    notes,
    // A take is named by its place alone: nothing of what it is reaches the judge.
    takes: units.map((unit, index) => ({
      id: `t${index}`,
      url: `data:audio/unknown;base64,${bytesOf(folder, unit).toString('base64')}`,
    })),
  })
  const { status, text } = await post(
    `${api.url}/judge`,
    api.token,
    new TextEncoder().encode(hearing),
  )
  if (status !== 200) throw new Error(`the worker answered ${status}: ${text.slice(0, 600)}`)
  const said: unknown = JSON.parse(text)
  const result = decodeAudioJudgeResult(said)
  if (!result.ok)
    throw new Error(`the judge's answer is not the contract's: ${result.violation.message}`)
  return wholeResult.parse(said)
}
