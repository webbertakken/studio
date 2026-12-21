/**
 * Expanding a base query (docs/specs/015-studio/brainstorming.md, Expanding a query; blueprint A5),
 * shared by the page and the CLI: focus it while reading it, ask for each of its parts that is
 * `idle` at once (directions, both lenses), then each direction's ideas as soon as the directions
 * arrive. A part's answer carries what it wrote, so it is shown at once, folded into the view,
 * without reading the view again (spec, Speed). A part another request is writing is read again
 * every `VIEW_POLL_MS` until it leaves `writing`. A part that failed is never asked for again
 * here: only Retry asks.
 */

import { sleep } from '../kernel'
import type {
  BrainstormIdea,
  BrainstormPicture,
  BrainstormQuery,
  Lens,
  PartName,
  PartState,
  PictureStatus,
  QueryView,
} from '../types/brainstorm'
import { VIEW_POLL_MS } from './limits'

/** What a part's route answers: `done` (or `writing` while another request writes it). */
export type PartAnswer = { readonly state: PartState }

/** A base query's directions route answers its directions, every set. */
export type DirectionsAnswer = PartAnswer & { readonly directions: ReadonlyArray<BrainstormQuery> }

/** A lens's route answers its pictures. */
export type LensAnswer = PartAnswer & { readonly pictures: ReadonlyArray<BrainstormPicture> }

/** A direction's ideas route answers its ideas, each with its picture. */
export type IdeasAnswer = PartAnswer & { readonly ideas: ReadonlyArray<BrainstormIdea> }

/** The routes an expansion calls; the page and the CLI each bind them to their own client. */
export type ExpansionApi = {
  readonly focus: (brainstormId: string, queryId: string) => Promise<unknown>
  readonly view: (queryId: string) => Promise<QueryView>
  readonly writeDirections: (queryId: string) => Promise<DirectionsAnswer>
  readonly writePictures: (queryId: string, lens: Lens) => Promise<LensAnswer>
  readonly writeIdeas: (queryId: string) => Promise<IdeasAnswer>
}

/** A part of one query: the base query's directions or lenses, or a direction's ideas. */
export type PartKey = { readonly queryId: string; readonly part: PartName }

export type ExpansionEvents = {
  /** Every newer view of the base query, as parts arrive. */
  readonly onView?: (view: QueryView) => void
  /** A part's route refused or failed; the part says so in its place. */
  readonly onRefusal?: (key: PartKey, error: unknown) => void
  /** Stops the expansion: the operator moved to another base query. */
  readonly signal?: AbortSignal
  /** How a wait is spent; a test passes one that resolves at once. */
  readonly sleep?: (ms: number) => Promise<void>
  /**
   * The view the caller shows now, when it keeps fresher picture states than the expansion's own
   * last read (the page reads them on every realtime hint); an answer is folded into it.
   */
  readonly current?: () => QueryView | null
}

const DONE = { state: 'done', error: null } as const

const withPartDone = <T extends BrainstormQuery>(query: T, part: PartName): T => ({
  ...query,
  parts: { ...query.parts, [part]: DONE },
})

/** By lens, then position: the order the view reads them in. */
const byPlace = (one: BrainstormPicture, other: BrainstormPicture) =>
  one.slot === other.slot ? one.position - other.position : one.slot < other.slot ? -1 : 1

/** Answers folded into a view, as a read of the view after the answer would show it. */
export const Fold = {
  directions: (view: QueryView, answer: DirectionsAnswer): QueryView => ({
    ...view,
    query: withPartDone(view.query, 'directions'),
    directions: answer.directions.map((direction) => ({
      ...direction,
      ideas: view.directions.find((shown) => shown.id === direction.id)?.ideas ?? [],
    })),
  }),

  lens: (view: QueryView, lens: Lens, answer: LensAnswer): QueryView => ({
    ...view,
    query: withPartDone(view.query, lens),
    pictures: [
      ...view.pictures.filter((picture) => picture.slot !== lens),
      ...answer.pictures,
    ].toSorted(byPlace),
  }),

  ideas: (view: QueryView, directionId: string, answer: IdeasAnswer): QueryView => ({
    ...view,
    directions: view.directions.map((direction) =>
      direction.id === directionId
        ? { ...withPartDone(direction, 'ideas'), ideas: answer.ideas }
        : direction,
    ),
  }),

  /** The Gallery's takes as its route answered them (spec, Gallery view). */
  gallery: (view: QueryView, pictures: ReadonlyArray<BrainstormPicture>): QueryView => ({
    ...view,
    query: withPartDone(view.query, 'gallery'),
    gallery: pictures,
  }),

  /** Pictures' states replaced by fresher ones, read on their own. */
  statuses: (view: QueryView, statuses: ReadonlyArray<PictureStatus>): QueryView => {
    const byId = new Map(statuses.map((status) => [status.id, status]))
    const fresh = (picture: BrainstormPicture): BrainstormPicture => {
      const status = byId.get(picture.id)
      return status === undefined ? picture : { ...picture, ...status }
    }
    return {
      ...view,
      pictures: view.pictures.map(fresh),
      gallery: view.gallery.map(fresh),
      directions: view.directions.map((direction) => ({
        ...direction,
        ideas: direction.ideas.map((idea) =>
          idea.picture === null ? idea : { ...idea, picture: fresh(idea.picture) },
        ),
      })),
    }
  },
} as const

/** A part's state in a view of the base query, or undefined when the view does not hold it. */
const partStateIn = (view: QueryView, key: PartKey): PartState | undefined => {
  if (key.queryId === view.query.id) return view.query.parts[key.part].state
  return view.directions.find((direction) => direction.id === key.queryId)?.parts[key.part].state
}

export const Expansion = {
  /** Expand `queryId` of `brainstormId`, answering the last view read. */
  run: async (
    api: ExpansionApi,
    target: { readonly brainstormId: string; readonly queryId: string },
    events: ExpansionEvents = {},
  ): Promise<QueryView> => {
    const wait = events.sleep ?? sleep
    const stopped = () => events.signal?.aborted === true
    // Focusing sets the queued pictures of other queries aside; the view need not wait for it.
    let [, latest] = await Promise.all([
      api.focus(target.brainstormId, target.queryId),
      api.view(target.queryId),
    ])
    let reads = 0
    let shown = 0
    events.onView?.(latest)

    /** Show an answer folded into the view shown now; a read that started before it is not shown. */
    const fold = (change: (view: QueryView) => QueryView) => {
      if (stopped()) return
      reads += 1
      shown = reads
      const current = events.current?.()
      latest = change(current?.query.id === latest.query.id ? current : latest)
      events.onView?.(latest)
    }

    /** Read the view again; a read that started after a later one finished is not shown. */
    const refresh = async (): Promise<QueryView> => {
      reads += 1
      const order = reads
      const view = await api.view(target.queryId)
      if (order > shown && !stopped()) {
        shown = order
        latest = view
        events.onView?.(view)
      }
      return view
    }

    /** Wait for a part another request writes, until it leaves `writing`. */
    const settle = async (key: PartKey): Promise<void> => {
      while (!stopped()) {
        const view = await refresh()
        if (partStateIn(view, key) !== 'writing') return
        await wait(VIEW_POLL_MS)
      }
    }

    /** Ask for a part and show its answer, or wait for the request already writing it. */
    const part = async <T extends PartAnswer>(
      key: PartKey,
      ask: () => Promise<T>,
      show: (view: QueryView, answer: T) => QueryView,
    ): Promise<void> => {
      if (stopped()) return
      const state = partStateIn(latest, key)
      if (state === 'writing') {
        await settle(key)
        return
      }
      if (state !== 'idle') return
      let answer: T
      try {
        answer = await ask()
      } catch (error) {
        events.onRefusal?.(key, error)
        await refresh()
        return
      }
      if (answer.state === 'writing') {
        await settle(key)
        return
      }
      fold((view) => show(view, answer))
    }

    const base = target.queryId
    const lens = (name: Lens) =>
      part(
        { queryId: base, part: name },
        () => api.writePictures(base, name),
        (view, answer) => Fold.lens(view, name, answer),
      )
    const ideas = async () => {
      await part(
        { queryId: base, part: 'directions' },
        () => api.writeDirections(base),
        Fold.directions,
      )
      if (stopped()) return
      await Promise.all(
        latest.directions.map((direction) =>
          part(
            { queryId: direction.id, part: 'ideas' },
            () => api.writeIdeas(direction.id),
            (view, answer) => Fold.ideas(view, direction.id, answer),
          ),
        ),
      )
    }
    await Promise.all([ideas(), lens('wide'), lens('deep')])
    return latest
  },
} as const
