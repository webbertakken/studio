// How fast the studio's machines work now (playground.md, Pace): what Make says of the wait, before the press and after.
import { Codec, type Decoder } from '../kernel'

export type Pace = {
  /** How many runs wait for a machine, everyone's; `MOST_COUNTED` stands for that many or more. */
  readonly waiting: number
  /** How long a run usually takes once a machine has it, in seconds, by registry model id. */
  readonly secondsByModel: Readonly<Record<string, number>>
}

/** The queue is counted this far: past it a maker only needs to know that it is long. */
const MOST_COUNTED = 100
const MINUTE_SECONDS = 60
/** From here on a time is said in minutes. */
const MINUTES_FROM_SECONDS = 115
/** Seconds are said in steps: a usual time is no promise. */
const STEP_SECONDS = 5

const median = (values: ReadonlyArray<number>): number => {
  const sorted = values.toSorted((left, right) => left - right)
  return sorted[Math.floor((sorted.length - 1) / 2)] ?? 0
}

export const Pace = {
  MOST_COUNTED,
  unknown: { waiting: 0, secondsByModel: {} } satisfies Pace,
  /** The pace of finished runs: each model's median, so one cold start does not stand for the rest. */
  of: (
    waiting: number,
    runs: ReadonlyArray<{ readonly model: string; readonly seconds: number }>,
  ): Pace => {
    const byModel = Map.groupBy(
      runs.filter(({ seconds }) => Number.isFinite(seconds) && seconds > 0),
      ({ model }) => model,
    )
    return {
      waiting,
      secondsByModel: Object.fromEntries(
        [...byModel].map(([model, its]) => [
          model,
          Math.round(median(its.map(({ seconds }) => seconds))),
        ]),
      ),
    }
  },
  /** "about 20 s", "about 3 min"; null for a model nothing is known of. */
  words: (pace: Pace, model: string | null): string | null => {
    const seconds = model === null ? undefined : pace.secondsByModel[model]
    if (seconds === undefined) return null
    return seconds < MINUTES_FROM_SECONDS
      ? `about ${Math.max(STEP_SECONDS, Math.round(seconds / STEP_SECONDS) * STEP_SECONDS)} s`
      : `about ${Math.round(seconds / MINUTE_SECONDS)} min`
  },
  /** "7 runs wait"; null while the run that is asked about is the only one. */
  waitingWords: ({ waiting }: Pace): string | null => {
    if (waiting < 2) return null
    return `${waiting >= MOST_COUNTED ? `${MOST_COUNTED} or more` : waiting} runs wait`
  },
  decode: Codec.object({
    waiting: Codec.number,
    secondsByModel: Codec.record(Codec.number),
  }) satisfies Decoder<Pace>,
} as const
