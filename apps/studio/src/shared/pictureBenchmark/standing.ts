// How a model stands over the cases of one mode (picture-benchmark.md, "What passes"): pure rules, shared by the studio
// and whoever reads its numbers.
import { sumBy } from '../kernel'
import type {
  BenchMetrics,
  BenchModel,
  BenchResult,
  OwnerSaid,
  ShownResult,
  Standing,
} from './pictureBenchmark'

/** Above this share of change outside the boxes, what ships differs from what the model returned. */
export const MOST_LEAKAGE = 0.03
/** Above this share the frame itself moved, which no compositing repairs. */
export const MOST_DRIFT = 0.2
/** A generated picture has at least this share of edges, */
export const LEAST_CLUTTER = 0.13
/** this many things to see, where they were counted, */
export const LEAST_ELEMENTS = 20
/** and this many pixels on its shorter side. */
export const LEAST_SIDE = 768

/** Whether the measures alone let a result pass. */
export const passesMeasures = (metrics: BenchMetrics | null): boolean => {
  if (metrics === null) return false
  if (metrics.kind === 'generate')
    return (
      metrics.clutter >= LEAST_CLUTTER &&
      (metrics.elementCount === null || metrics.elementCount >= LEAST_ELEMENTS) &&
      Math.min(metrics.width, metrics.height) >= LEAST_SIDE &&
      metrics.artefacts.length === 0
    )
  return (
    metrics.boxes.length > 0 &&
    metrics.boxes.every(({ verdict, placed }) => verdict === 'ok' && placed) &&
    metrics.drift <= MOST_DRIFT
  )
}

type Judged = Pick<BenchResult, 'status' | 'metrics' | 'agent'> & { readonly owner: OwnerSaid }

/** The word that counts: the owner's, else the agent's, else the measures'. */
export const passes = ({ status, metrics, agent, owner }: Judged): boolean => {
  const word = owner.verdict ?? agent?.verdict
  return word === undefined ? status === 'ok' && passesMeasures(metrics) : word === 'pass'
}

const disagree = ({ agent, owner }: Judged): boolean =>
  owner.verdict !== null && agent !== null && owner.verdict !== agent.verdict

/** How a model stands, from its own results in one mode. */
export const standingOf = (own: readonly ShownResult[]): Standing => {
  const count = (fits: (one: ShownResult) => boolean) => own.filter(fits).length
  const passed = count(passes)
  const timed = own.flatMap(({ seconds }) => (seconds === null ? [] : [seconds]))
  const matched = own.filter(({ matchedMetrics }) => matchedMetrics !== null)
  return {
    run: own.length,
    passed,
    measured: count(({ metrics }) => passesMeasures(metrics)),
    measuredMatched:
      matched.length === 0
        ? null
        : matched.filter(({ matchedMetrics }) => passesMeasures(matchedMetrics)).length,
    failedRuns: count(({ status }) => status === 'failed'),
    composited: count(({ metrics }) => metrics?.kind === 'edit' && metrics.leakage > MOST_LEAKAGE),
    drifted: count(({ metrics }) => metrics?.kind === 'edit' && metrics.drift > MOST_DRIFT),
    disagreements: count(disagree),
    costPerPassUsd: passed === 0 ? null : sumBy(own, ({ costUsd }) => costUsd ?? 0) / passed,
    meanSeconds: timed.length === 0 ? null : sumBy(timed, (seconds) => seconds) / timed.length,
  }
}

type Ranked = Pick<BenchModel, 'id'> & { readonly standing: Pick<Standing, 'run' | 'passed'> }

/**
 * The two models compared when the reader named none: the one that does the work now, beside the one that is recommended,
 * or else the one that passed most.
 */
export const pairOf = (
  models: readonly Ranked[],
  asked: { readonly reference: string | null; readonly other: string | null },
  { chosen, recommended }: { readonly chosen: string | null; readonly recommended: string | null },
): { readonly reference: string | null; readonly other: string | null } => {
  const known = (model: string | null) => (models.some(({ id }) => id === model) ? model : null)
  const best = models
    .filter(({ standing }) => standing.run > 0)
    .toSorted((left, right) => right.standing.passed - left.standing.passed)
    .map(({ id }) => id)
  const reference =
    known(asked.reference) ??
    known(chosen) ??
    known(recommended) ??
    best[0] ??
    models[0]?.id ??
    null
  const isOther = (model: string | null) => model !== null && model !== reference
  const other =
    known(asked.other) ??
    [known(recommended), ...best, ...models.map(({ id }) => id)].find(isOther) ??
    null
  return { reference, other }
}
