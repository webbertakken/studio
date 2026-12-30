import { describe, expect, it } from 'vitest'
import { describeDecodeFailure } from '../kernel'
import {
  type AudioJudgeTask,
  AudioJudgeResult,
  decodeAudioJudgeResult,
  decodeAudioJudgeTask,
  JudgeLimits,
} from './audioJudge'
import { decodeWorkerTaskPayload } from './workerDecoders'

/** 512 signed bytes, as a worker sends them. */
const PRINT = btoa(String.fromCharCode(...Array.from({ length: 512 }, (_, index) => index % 256)))

const TASK: AudioJudgeTask = {
  kind: 'audio_judge',
  subject: 'sound',
  brief: 'Harbour Lights: a crate is set down on the quay.',
  questions: [
    { id: 'dry-knock', ask: 'Is it a dry knock on wood?', wants: 'yes' },
    { id: 'voice', ask: 'Is there a voice?', wants: 'no' },
  ],
  captions: ['a dry knock on wood'],
  takes: [{ id: 'a1', url: 'https://studio.test/a1.wav' }],
  notes: 1,
}

/** The example of audio-judges.md, "The job", word for word but for the print it leaves out and its remarks. */
const EXAMPLE = `{
  "judge": "qwen25_omni_judge",
  "silence": { "dry-knock": 0.31 },
  "takes": [
    {
      "id": "a1",
      "answers": { "dry-knock": 0.87 },
      "likeness": 0.42,
      "production": 6.8,
      "enjoyment": 5.9,
      "print": "${PRINT}",
      "heard": "A dry wooden knock.",
      "change": "Make the tail shorter.",
      "measured": {
        "seconds": 0.62,
        "loudness": -19.4,
        "peak": -3.1,
        "clipped": 0,
        "startsAt": 0.01,
        "endsUnder": 38.5,
        "highUnder": 21.3,
        "music": null
      }
    }
  ],
  "seconds": 41.2
}`

/** The measures of a song that is drawn with this shape. */
const shaped = (shape: readonly number[]) => ({
  seconds: 180,
  loudness: -16,
  peak: -1,
  clipped: 0,
  startsAt: 0,
  endsUnder: 60,
  highUnder: null,
  music: { bpm: 84.5, key: null, loudest: -14.2, softest: -27, seam: 1.8, shape },
})

const refusalOf = (task: unknown): string => {
  const read = decodeAudioJudgeTask(task)
  return read.ok ? '' : describeDecodeFailure(read.violation)
}

describe('a hearing as it is queued', () => {
  it('is read as it was written, by the decoder of every task too', () => {
    expect(decodeAudioJudgeTask(TASK)).toEqual({ ok: true, value: TASK })
    expect(decodeWorkerTaskPayload(TASK)).toEqual({ ok: true, value: TASK })
  })

  it.each([
    ['an empty brief', { brief: ' ' }],
    ['a brief too long', { brief: 'a'.repeat(JudgeLimits.brief + 1) }],
    ['no question', { questions: [] }],
    [
      'a question too long',
      { questions: [{ id: 'long', ask: 'a'.repeat(JudgeLimits.ask + 1), wants: 'yes' }] },
    ],
    ['a question asked twice', { questions: [TASK.questions[0], TASK.questions[0]] }],
    ['too many questions', { questions: seventeen() }],
    ['no take', { takes: [] }],
    ['a take twice', { takes: [TASK.takes[0], TASK.takes[0]] }],
    ['too many sounds', { takes: takes(65) }],
    ['too many songs', { subject: 'music', takes: takes(25) }],
    ['too many captions', { captions: Array.from({ length: 7 }, () => 'a knock') }],
    ['notes on more than a hearing notes', { notes: 25 }],
    ['half a note', { notes: 1.5 }],
  ])('is refused with %s', (_, change) => {
    expect(refusalOf({ ...TASK, ...change })).not.toBe('')
  })

  it('takes 64 sounds and 24 songs', () => {
    expect(refusalOf({ ...TASK, takes: takes(64) })).toBe('')
    expect(refusalOf({ ...TASK, subject: 'music', takes: takes(24) })).toBe('')
  })
})

describe('what a judge answers', () => {
  it('is read from the example of the contract', () => {
    const read = decodeAudioJudgeResult(JSON.parse(EXAMPLE))

    const example: unknown = JSON.parse(EXAMPLE)
    expect(read.ok && read.value).toEqual(example)
  })

  it('may come from a worker that does not measure', () => {
    const { takes, ...answered } = JSON.parse(EXAMPLE) as { takes: Record<string, unknown>[] }
    const [{ measured: _, ...unmeasured } = {}] = takes

    const read = decodeAudioJudgeResult({ ...answered, takes: [unmeasured] })

    expect(read.ok && read.value.takes).toEqual([{ ...unmeasured, measured: null }])
  })

  it.each([
    ['of a song and its shape', Array.from({ length: 200 }, (_, part) => part % 101)],
    ['of a song from a machine that draws none', null],
  ])('holds the measures %s, and says when it has no clear key', (_, shape) => {
    const { takes, ...answered } = JSON.parse(EXAMPLE) as { takes: Record<string, unknown>[] }
    const [take] = takes
    const measured = {
      ...(take?.measured as object),
      highUnder: null,
      music: { bpm: 84.5, key: null, loudest: -14.2, softest: -27, seam: 1.8, shape },
    }
    const result = { ...answered, takes: [{ ...take, measured }] }

    expect(decodeAudioJudgeResult(result)).toEqual({ ok: true, value: result })
  })

  it('may hold a take that could not be read, without likeness and without notes', () => {
    const answered = JSON.parse(EXAMPLE) as { takes: Record<string, unknown>[] }
    const [heard] = answered.takes
    const result = {
      ...answered,
      takes: [
        { ...heard, likeness: null, heard: null, change: null },
        { id: 'a2', failed: 'no sound could be read' },
      ],
    }

    expect(decodeAudioJudgeResult(result)).toEqual({ ok: true, value: result })
  })

  it.each([
    ['a probability above 1', { answers: { 'dry-knock': 1.2 } }],
    ['a clipped share above 1', { measured: { seconds: 1, clipped: 3 } }],
    ['a shape of another length', { measured: shaped([1, 2, 3]) }],
    ['a shape past its loudest', { measured: shaped(Array.from({ length: 200 }, () => 101)) }],
    ['a print of another length', { print: btoa('short') }],
    ['a print that is no base64', { print: '?'.repeat(684) }],
  ])('is refused with %s', (_, change) => {
    const answered = JSON.parse(EXAMPLE) as { takes: Record<string, unknown>[] }
    const read = decodeAudioJudgeResult({
      ...answered,
      takes: [{ ...answered.takes[0], ...change }],
    })

    expect(read.ok).toBe(false)
  })

  it('leaves no take of the hearing out: one it passed over, or half answered, has failed', () => {
    const read = decodeAudioJudgeResult(JSON.parse(EXAMPLE))
    if (!read.ok) throw new Error('the example does not read')
    const task = {
      ...TASK,
      takes: [...TASK.takes, { id: 'a2', url: 'https://studio.test/a2.wav' }],
    }

    const both = AudioJudgeResult.of(task, read.value)
    const knockAlone = AudioJudgeResult.of(
      { ...task, questions: task.questions.slice(0, 1) },
      read.value,
    )

    expect(both.takes).toEqual([
      { id: 'a1', failed: 'the judge left a question open' },
      { id: 'a2', failed: 'the judge said nothing of it' },
    ])
    expect(knockAlone.takes[0]).toEqual(read.value.takes[0])
  })
})

function takes(count: number) {
  return Array.from({ length: count }, (_, index) => ({
    id: `a${index}`,
    url: `https://studio.test/a${index}.wav`,
  }))
}

function seventeen() {
  return Array.from({ length: 17 }, (_, index) => ({
    id: `q${index}`,
    ask: 'Is it?',
    wants: 'yes',
  }))
}
