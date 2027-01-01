// The pace Make shows (playground.md, Pace), asked no more often than it is of use: the usual time moves slowly, and
// how many runs wait only matters to one that does.
import { Pace } from '../../../shared/types/pace'
import type {
  PlaygroundImage,
  PlaygroundMesh,
  PlaygroundSvg,
} from '../../../shared/types/playground'
import { loadPace } from './playgroundApi'

const KEPT_MS = 10 * 60 * 1000

/** Whether any of `runs` waits for a team machine. */
export const anyWaits = (
  runs: ReadonlyArray<PlaygroundImage | PlaygroundMesh | PlaygroundSvg>,
): boolean =>
  runs.some(
    (run) =>
      run.status === 'pending' &&
      run.startedAt === null &&
      !('route' in run && run.route === 'hosted'),
  )

export const createPaces = (load: typeof loadPace = loadPace, clock: () => number = Date.now) => {
  const kept = new Map<string, { readonly pace: Pace; readonly at: number }>()
  /** The pace of `models`: read anew while a run waits, else as it was read in the last ten minutes. */
  return async (models: ReadonlyArray<string>, isWaiting: boolean): Promise<Pace> => {
    if (models.length === 0 && !isWaiting) return Pace.unknown
    const key = models.toSorted().join()
    const last = kept.get(key)
    if (last && !isWaiting && clock() - last.at < KEPT_MS) return last.pace
    const pace = await load(models)
    if (pace) kept.set(key, { pace, at: clock() })
    return pace ?? last?.pace ?? Pace.unknown
  }
}

export const readPace = createPaces()
