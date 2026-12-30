import type { JudgeSubject } from '../types/audioJudge'
import { drawn } from './drawn.fixture'
import type {
  BenchCase,
  BenchedJudge,
  BenchScore,
  BenchTruth,
  JudgeBenchmark,
} from './judgeBenchmark'

/**
 * An invented benchmark of invented judges, for "Harbour Lights", a game that does not exist. No number of it was ever
 * measured. `files` are the takes it names, over and over.
 */

type Shares = Readonly<Partial<Record<Test, number>>>
type Test = 'webber' | 'right-place' | 'planted-faults' | 'wrong-words'

const TESTS: Readonly<Record<Test, { readonly cases: number; readonly takes: number }>> = {
  webber: { cases: 30, takes: 5 },
  'right-place': { cases: 24, takes: 6 },
  'planted-faults': { cases: 60, takes: 2 },
  'wrong-words': { cases: 25, takes: 2 },
}
const NAMES: readonly Test[] = ['webber', 'right-place', 'planted-faults', 'wrong-words']

const MOMENTS = [
  ['A boat docks', 'a soft knock of wood, then the rope lands'],
  ['A lamp is lit', 'a wick catches, close by'],
  ['A crate is set down', 'a dull thud on planks'],
  ['The bell buoy sways', 'a small bell, far out'],
  ['An oar dips', 'water parts, once'],
  ['The storm shutter falls', 'heavy wood on stone'],
] as const

const APACHE = {
  of: 'The weights',
  name: 'Apache-2.0',
  source: 'https://www.apache.org/licenses/LICENSE-2.0',
}

const judge = (model: string, label: string, more: Partial<BenchedJudge> = {}): BenchedJudge => ({
  model,
  label,
  licences: [APACHE],
  memoryGib: { peak: 8 },
  state: 'heard',
  timings: [{ task: 'sound', takes: 24, seconds: 9 }],
  note: null,
  tasks: ['sound', 'music'],
  weighedBy: { sound: 'judge', music: 'judge' },
  ...more,
})

/** Each judge, and the share it gets right of each test; one that heard a part has its share of the cases beside it. */
const HEARD: readonly {
  readonly judge: BenchedJudge
  readonly right: Shares
  readonly part?: number
}[] = [
  {
    judge: judge('harbour-ear', 'Harbour Ear', {
      state: 'default',
      memoryGib: { peak: 2, free: 4 },
      loadSeconds: 13,
      timings: [
        { task: 'sound', takes: 24, seconds: 3 },
        { task: 'music', takes: 20, seconds: 26 },
      ],
      note: 'It writes no notes.',
      weighedBy: { sound: 'sum', music: 'sum of songs' },
    }),
    right: { webber: 0.57, 'right-place': 0.8, 'planted-faults': 0.82, 'wrong-words': 0.92 },
  },
  {
    judge: judge('gull', 'Gull 7B'),
    right: { webber: 0.6, 'right-place': 0.74, 'planted-faults': 0.72, 'wrong-words': 0.96 },
  },
  {
    judge: judge('foghorn', 'Foghorn 8B', { state: 'sample', memoryGib: null, timings: [] }),
    right: { 'right-place': 0.7, 'planted-faults': 0.7, 'wrong-words': 1 },
    part: 0.25,
  },
  {
    judge: judge('lantern', 'Lantern', { memoryGib: { peak: 5, free: 7 } }),
    right: { webber: 0.5, 'right-place': 0.66, 'planted-faults': 0.76, 'wrong-words': 0.8 },
  },
  {
    judge: judge('tidewater', 'Tidewater Instruct'),
    right: { webber: 0.63, 'right-place': 0.79, 'planted-faults': 0.64, 'wrong-words': 0.88 },
  },
  {
    judge: judge('keeper', 'Keeper 12B', { memoryGib: { peak: 14 } }),
    right: { webber: 0.55, 'right-place': 0.83, 'planted-faults': 0.8, 'wrong-words': 0.84 },
  },
]

const around = (value: number, cases: number) => {
  const half = Math.min(0.2, 0.8 * Math.sqrt((value * (1 - value)) / cases))
  return { value, low: value - half, high: value + half }
}

const scoreOf = (
  task: JudgeSubject,
  suite: string,
  by: string,
  {
    mix,
    value,
    cases,
    unheard = 0,
  }: { mix: string; value: number; cases: number; unheard?: number },
): BenchScore => ({
  by,
  mix,
  task,
  suite,
  set: null,
  cases,
  unheard,
  measure: 'pairs',
  right: around(value, cases),
  fits: null,
})

const LETTERS = ['a', 'b', 'c', 'd', 'e', 'f'] as const
const truthOf = (test: Test, best: string, takes: readonly string[]): BenchTruth => {
  const others = takes.filter((take) => take !== best)
  const [other = ''] = others
  switch (test) {
    case 'webber':
      return { kind: 'order', groups: [[best], others] }
    case 'right-place':
      return {
        kind: 'labels',
        labels: Object.fromEntries(takes.map((take, at) => [take, at % 2 === 0 ? 1 : 0])),
      }
    case 'planted-faults':
      return { kind: 'pair', better: best, worse: other, fault: 'tail cut' }
    default:
      return { kind: 'pair', better: best, worse: other }
  }
}

const QUESTIONS = [
  { id: 'q01', ask: 'Is it dry?', wants: 'yes' as const },
  { id: 'q02', ask: 'Is it over at once?', wants: 'yes' as const },
  { id: 'q03', ask: 'Is there a voice?', wants: 'no' as const },
]

const briefOf = (at: number) => {
  const [moment, heard] = MOMENTS[at % MOMENTS.length] ?? MOMENTS[0]
  return `Harbour Lights, a game in which ferries come in at night. The moment: ${moment.toLowerCase()}. What a player should hear: ${heard}.`
}

export const harbourBenchmark = ({
  judges: count = 3,
  files,
}: {
  readonly judges?: number
  readonly files: readonly string[]
}): JudgeBenchmark => {
  const heard = HEARD.slice(0, count)
  const casesOf = (task: JudgeSubject, test: Test): readonly BenchCase[] =>
    Array.from({ length: TESTS[test].cases }, (_, at) => {
      const draw = drawn(at * 31 + test.length)
      const takes = LETTERS.slice(0, TESTS[test].takes)
      const best = takes[at % takes.length] ?? 'a'
      return {
        id: `${test}-${task}-${at + 1}`,
        task,
        suite: test,
        set: test,
        sure: 'made',
        brief: briefOf(at),
        isAside: false,
        truth: truthOf(test, best, takes),
        takes: takes.map((take, index) => ({
          take,
          file: files[(at + index) % files.length] ?? '',
          seconds: 0.6,
          brief: `brief-${(at + (test === 'wrong-words' && take !== best ? 1 : 0)) % MOMENTS.length}`,
        })),
        said: heard.flatMap(({ judge: by, right, part = 1 }) => {
          const share = right[test]
          const { cases } = TESTS[test]
          if (share === undefined || at >= cases * part) return []
          const isRight = (at * 7) % 10 < share * 10
          const scores = takes.map(
            (take) => 1.3 + draw() * 0.2 + (take === best && isRight ? 0.3 : 0),
          )
          return [
            {
              by: by.model,
              scores,
              answers: takes.map(() => ({ q01: draw(), q02: draw(), q03: draw() * 0.3 })),
              right: isRight ? 1 : 0.25,
            },
          ]
        }),
      }
    })
  const tasks = ['sound', 'music'] as const
  return {
    version: 1,
    judges: [
      ...heard.map((one) => one.judge),
      judge('siren', 'Siren 30B', {
        state: 'dropped',
        licences: [],
        memoryGib: null,
        timings: [],
        tasks: [],
        note: 'Not run: it does not fit on the card.',
      }),
      judge('wreckers-choir', 'Wreckers’ Choir', {
        state: 'dropped',
        licences: [{ ...APACHE, name: 'CC-BY-NC-4.0' }],
        memoryGib: null,
        timings: [],
        tasks: [],
        note: 'Never run: its licence does not let us use it.',
      }),
    ],
    choices: [
      {
        role: 'judge_sound',
        model: 'harbour-ear',
        why: 'No other judge does clearly better at any test, and it asks the least of a machine.',
      },
      {
        role: 'judge_music',
        model: 'harbour-ear',
        why: 'No other judge does clearly better at any test, and it asks the least of a machine.',
      },
    ],
    limits: ['A judge says that a sound fits its moment, never that the owner will like it.'],
    gaps: ['Whether a judge names a fault in words'],
    scores: tasks.flatMap((task) =>
      NAMES.flatMap((test) => {
        const { cases } = TESTS[test]
        return [
          scoreOf(task, test, 'rival', {
            mix: 'dullness',
            value: test === 'webber' ? 0.62 : 0.5,
            cases,
          }),
          scoreOf(task, test, 'rival', { mix: 'length', value: 0.5, cases }),
          ...heard.flatMap(({ judge: by, right, part = 1 }) => {
            const value = right[test]
            if (value === undefined) return []
            const own = Math.ceil(cases * part)
            return [
              scoreOf(task, test, by.model, {
                mix: by.weighedBy[task] ?? 'judge',
                value,
                cases: own,
                unheard: cases - own,
              }),
            ]
          }),
        ]
      }),
    ),
    briefs: Object.fromEntries(
      MOMENTS.map((_, at) => [`brief-${at}`, { brief: briefOf(at), questions: QUESTIONS }]),
    ),
    cases: tasks.flatMap((task) => NAMES.flatMap((test) => casesOf(task, test))),
  }
}
