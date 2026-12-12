/**
 * Filling a base query's Gallery (docs/specs/015-studio/brainstorming.md, Gallery view), shared by
 * the page and the CLI: ask the angles route with the slider's count until it answers as many takes
 * (two an angle); each answer carries every take so far, shown at once. While another request writes
 * the next angles the route answers `writing`, and the ask is repeated every `VIEW_POLL_MS`. A refusal
 * ends the run with what was written; only Retry asks again.
 */

import { sleep } from '../kernel'
import type { BrainstormPicture } from '../types/brainstorm'
import type { PartAnswer, PartKey } from './expansion'
import { TAKES_PER_ANGLE, VIEW_POLL_MS } from './limits'

/** The angles route answers every take of the query so far. */
export type AnglesAnswer = PartAnswer & { readonly pictures: ReadonlyArray<BrainstormPicture> }

/** The route a Gallery run calls; the page and the CLI each bind it to their own client. */
export type GalleryApi = {
  readonly writeAngles: (queryId: string, angles: number) => Promise<AnglesAnswer>
}

export type GalleryEvents = {
  /** Every takes answer, in order. */
  readonly onTakes?: (pictures: ReadonlyArray<BrainstormPicture>) => void
  /** The route refused: the Gallery says so in its place. */
  readonly onRefusal?: (key: PartKey, error: unknown) => void
  /** Stops the run: the operator moved on, or moved the slider. */
  readonly signal?: AbortSignal
  /** How a wait is spent; a test passes one that resolves at once. */
  readonly sleep?: (ms: number) => Promise<void>
}

export const Gallery = {
  /** Fill `queryId`'s Gallery to `angles` angles, answering the last takes shown. */
  run: async (
    api: GalleryApi,
    target: { readonly queryId: string; readonly angles: number },
    events: GalleryEvents = {},
  ): Promise<ReadonlyArray<BrainstormPicture>> => {
    const wait = events.sleep ?? sleep
    const stopped = () => events.signal?.aborted === true
    const wanted = target.angles * TAKES_PER_ANGLE
    let shown: ReadonlyArray<BrainstormPicture> = []
    while (!stopped()) {
      let answer: AnglesAnswer
      try {
        answer = await api.writeAngles(target.queryId, target.angles)
      } catch (error) {
        if (!stopped()) events.onRefusal?.({ queryId: target.queryId, part: 'gallery' }, error)
        return shown
      }
      if (stopped()) return shown
      if (answer.state === 'writing') {
        await wait(VIEW_POLL_MS)
        continue
      }
      const grew = answer.pictures.length > shown.length
      shown = answer.pictures
      events.onTakes?.(shown)
      if (shown.length >= wanted || !grew) return shown
    }
    return shown
  },
} as const
