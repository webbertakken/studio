// The two benchmarks that an agent brings in, each a folder: one file of results, and the files it names by their bytes.
import type { z } from 'zod'
import { judgeBenchmark, JudgeBenchmark } from '../../src/shared/listening/judgeBenchmark'
import { benchPush, BenchPush } from '../../src/shared/pictureBenchmark/pictureBenchmark'

const count = new Intl.NumberFormat('en-GB')
export const counted = (many: number, one: string): string =>
  `${count.format(many)} ${one}${many === 1 ? '' : 's'}`

/** What a folder holds, ready to be sent. */
export type Held = {
  readonly body: object
  readonly files: readonly string[]
  readonly counts: Readonly<Record<string, number>>
  /** What a push sends beside its files, and who reads it. */
  readonly tells: readonly string[]
  /** What was brought in, in a few words. */
  readonly brought: string
}

export type Matter = {
  readonly results: string
  readonly folder: string
  readonly api: string
  /** One of its files: "take". */
  readonly file: string
  /** Who opens those: "which the owner alone hears". */
  readonly opened: string
  readonly read: (value: unknown) => z.ZodSafeParseResult<Held>
}

const judges = judgeBenchmark.transform((whole): Held => ({
  body: whole,
  files: JudgeBenchmark.filesOf(whole),
  counts: { judges: whole.judges.length, cases: whole.cases.length },
  tells: [
    `the numbers of ${counted(whole.judges.length, 'judge')}, which every member reads`,
    `${counted(whole.cases.length, 'case')} with their briefs, which the owner alone opens`,
  ],
  brought: `${counted(whole.judges.length, 'judge')} on ${counted(whole.cases.length, 'case')}`,
}))

const pictures = benchPush.transform((push): Held => {
  const { cases, models, results, decisions } = push
  return {
    body: push,
    files: BenchPush.picturesOf(push),
    counts: {
      cases: cases.length,
      models: models.length,
      results: results.length,
      decisions: decisions.length,
    },
    tells: [
      `${counted(models.length, 'model')} and how they stand, which every member reads`,
      `${counted(cases.length, 'case')}, ${counted(results.length, 'result')} and ${counted(decisions.length, 'recommendation')}, which the owner alone opens`,
    ],
    brought: [
      counted(cases.length, 'case'),
      counted(models.length, 'model'),
      counted(results.length, 'result'),
      counted(decisions.length, 'recommendation'),
    ].join(', '),
  }
})

/** Told apart by the name of their results. */
export const MATTERS = {
  pictures: {
    results: 'pictures.json',
    folder: 'pictures',
    api: '/api/v1/generation/picture-benchmark',
    file: 'picture',
    opened: 'which the owner alone opens',
    read: (value) => pictures.safeParse(value),
  },
  judges: {
    results: 'results.json',
    folder: 'audio',
    api: '/api/v1/generation/judge-benchmark',
    file: 'take',
    opened: 'which the owner alone hears',
    read: (value) => judges.safeParse(value),
  },
} as const satisfies Record<string, Matter>
