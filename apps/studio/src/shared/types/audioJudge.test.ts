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
      "change": "Make the tail shorter."
    }
  ],
  "seconds": 41.2
}`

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
