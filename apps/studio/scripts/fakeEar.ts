/**
 * A judge that hears nothing: it answers a hearing by the contract (docs/specs/009-generation/audio-judges.md), its
 * numbers drawn from the bytes of each take and the words of each question. The same take answers the same, always.
 */
import { createHash } from 'node:crypto'
import { z } from 'zod'

export const FAKE_JUDGE = {
  id: 'fake-judge',
  displayName: 'A judge that hears nothing',
  kind: 'audio_judge',
  engine: 'torch',
  vramGbEstimate: 1,
  files: [],
  cliDefaults: { pipeline: 'fake_judge', maxVramGib: 1 },
  supportedFields: ['brief', 'questions', 'captions', 'takes', 'notes'],
  exposedFields: [],
} as const

const hearing = z.object({
  kind: z.literal('audio_judge'),
  subject: z.enum(['sound', 'music']),
  questions: z.array(z.object({ id: z.string(), ask: z.string(), wants: z.enum(['yes', 'no']) })),
  captions: z.array(z.string()),
  takes: z.array(z.object({ id: z.string(), url: z.string() })),
  notes: z.number(),
})

const digestOf = (...parts: readonly (string | Uint8Array)[]): Buffer => {
  const hash = createHash('sha512')
  for (const part of parts) hash.update(part)
  return hash.digest()
}

/** A share from 0 to 1, always the same of the same parts. */
const shareOf = (...parts: readonly (string | Uint8Array)[]): number =>
  Math.round((digestOf(...parts).readUInt16BE(0) / 0xffff) * 1000) / 1000

/** 512 signed bytes: eight digests of the take. */
const printOf = (bytes: Uint8Array): string =>
  btoa(
    String.fromCharCode(
      ...Array.from({ length: 8 }, (_, index) => [...digestOf(String(index), bytes)]).flat(),
    ),
  )

const answerTo = (
  { ask, wants }: { readonly ask: string; readonly wants: string },
  bytes: Uint8Array,
) => {
  // Some takes fit better than others as a whole, and each some questions better than others.
  const met = 0.3 + 0.45 * shareOf('fit', bytes) + 0.24 * shareOf(ask, bytes)
  return Math.round((wants === 'yes' ? met : 1 - met) * 1000) / 1000
}

/** What is measured of a song: one of ten falls silent, one of ten jumps where its loop closes. */
const songMeasures = (bytes: Uint8Array) => ({
  seconds: 180,
  loudness: shareOf('loudness', bytes) < 0.1 ? -70 : -16,
  music: {
    bpm: 60 + Math.round(80 * shareOf('bpm', bytes)),
    key: shareOf('key', bytes) < 0.5 ? 'E minor' : null,
    loudest: -13,
    softest: -21,
    seam: shareOf('seam', bytes) < 0.1 ? 50 : 3,
    shape: Array.from({ length: 200 }, (_, part) => Math.round(100 * shareOf(String(part), bytes))),
  },
})

/** What the judge answers `task`; each take is brought in from the address the task names. */
export const heardByNobody = async (task: unknown): Promise<unknown> => {
  const { subject, questions, captions, takes, notes } = hearing.parse(task)
  const heard = await Promise.all(
    takes.map(async ({ id, url }) => {
      const answer = await fetch(url).catch(() => null)
      if (answer?.ok !== true) return { id, failed: `HTTP ${answer?.status ?? 'nobody there'}` }
      const bytes = new Uint8Array(await answer.arrayBuffer())
      const answers = Object.fromEntries(questions.map((one) => [one.id, answerTo(one, bytes)]))
      return {
        id,
        answers,
        likeness: captions.length === 0 ? null : 0.15 + 0.3 * shareOf('likeness', bytes),
        production: 4 + 4 * shareOf('production', bytes),
        enjoyment: 4 + 4 * shareOf('enjoyment', bytes),
        print: printOf(bytes),
        heard: null as string | null,
        change: null as string | null,
        measured: {
          seconds: (bytes.length - 44) / 88_200,
          loudness: -20,
          peak: -3,
          clipped: 0,
          startsAt: 0,
          endsUnder: 40,
          highUnder: 20,
          music: null,
          ...(subject === 'music' ? songMeasures(bytes) : {}),
        },
      }
    }),
  )
  const best = heard.filter((take) => 'answers' in take).slice(0, notes)
  for (const take of best) {
    if (!('answers' in take)) continue
    take.heard = 'A sound nobody listened to.'
    take.change = 'Make it drier.'
  }
  return {
    judge: 'fake_judge',
    silence: Object.fromEntries(questions.map((one) => [one.id, 0.1])),
    takes: heard,
    seconds: 1,
  }
}
