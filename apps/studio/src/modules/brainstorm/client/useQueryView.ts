/**
 * The base query as the canvas shows it (docs/specs/015-studio/brainstorming.md, Expanding a query
 * and Speed): expanded when it becomes the base query, each part shown as it arrives; its pictures'
 * states read every 2 s while a picture is in flight. A base query seen before shows at once while
 * it is read again. Arriving words are announced politely.
 */

import { useCallback, useEffect, useRef, useState } from 'react'
import { Expansion, Fold, type PartKey } from '../../../shared/brainstorm/expansion'
import { Gallery } from '../../../shared/brainstorm/gallery'
import { VIEW_POLL_MS, WAITING_FOR_WORKER_MS } from '../../../shared/brainstorm/limits'
import { REFUSAL_SENTENCES } from '../../../shared/brainstorm/refusals'
import { sumBy } from '../../../shared/kernel'
import { telemetry } from '../../../shared/telemetry'
import type { BrainstormPicture, Lens, PartName, QueryView } from '../../../shared/types/brainstorm'
import { refusalOf, sentenceOf, type BrainstormApi } from './brainstormApi'

/** A picture whose job has not landed yet. */
const inFlight = (picture: BrainstormPicture): boolean =>
  picture.state === 'queued' || picture.state === 'running'

/** Every picture a view shows: its solution pictures, its directions' idea pictures and its takes. */
const picturesOf = (view: QueryView): BrainstormPicture[] => [
  ...view.pictures,
  ...view.gallery,
  ...view.directions.flatMap((direction) =>
    direction.ideas.flatMap((idea) => (idea.picture === null ? [] : [idea.picture])),
  ),
]

/** Whether a picture has waited queued longer than a worker takes to pick one up. */
export const waitingForWorker = (view: QueryView, now: number): boolean =>
  picturesOf(view).some(
    (picture) =>
      picture.state === 'queued' && now - Date.parse(picture.queuedAt) > WAITING_FOR_WORKER_MS,
  )

/** How many solution pictures of a lens a view holds. */
const queued = (view: QueryView, lens: Lens) =>
  view.pictures.filter((picture) => picture.slot === lens).length

/** How many ideas a view holds. */
const ideas = (view: QueryView) => sumBy(view.directions, (direction) => direction.ideas.length)

/** What a newer view adds, said aloud (spec, Accessibility). */
export const announcementOf = (before: QueryView | null, after: QueryView): string | null => {
  if (before === null || before.query.id !== after.query.id) return null
  const said: string[] = []
  if (before.directions.length < after.directions.length) said.push('Four directions written')
  for (const lens of ['wide', 'deep'] as const)
    if (queued(before, lens) === 0 && queued(after, lens) > 0) said.push('Six pictures queued')
  if (ideas(before) < ideas(after)) said.push('Ideas written')
  if (before.gallery.length < after.gallery.length) said.push('Angles written')
  return said.length === 0 ? null : said.join('. ')
}

/** A map without one key. */
const without = <Value>(map: ReadonlyMap<string, Value>, key: string): Map<string, Value> => {
  const next = new Map(map)
  next.delete(key)
  return next
}

/** The wall clock, read again every `intervalMs` while it is not null. */
const useTick = (intervalMs: number | null): number => {
  const [now, setNow] = useState(() => Date.now())
  useEffect(() => {
    if (intervalMs === null) return undefined
    const timer = setInterval(() => setNow(Date.now()), intervalMs)
    return () => clearInterval(timer)
  }, [intervalMs])
  return now
}

/** A part's key, as text. */
const keyOf = (key: PartKey): string => `${key.queryId}:${key.part}`

/** The views of base queries seen on this page: returning to one shows it at once. */
const seen = new Map<string, QueryView>()

export function useQueryView(
  api: BrainstormApi,
  target: {
    readonly brainstormId: string
    readonly queryId: string
    /** The Gallery's angles while the Gallery is shown, else null: nothing is written for it. */
    readonly galleryAngles?: number | null
  } | null,
  onWords?: () => void,
) {
  const [view, setView] = useState<QueryView | null>(() =>
    target === null ? null : (seen.get(target.queryId) ?? null),
  )
  const [refusals, setRefusals] = useState<ReadonlyMap<string, string>>(new Map())
  const [announcement, setAnnouncement] = useState('')
  const shown = useRef<QueryView | null>(view)
  // Read through a ref, so a new callback never restarts the expansion.
  const wordsArrived = useRef(onWords)
  useEffect(() => {
    wordsArrived.current = onWords
  }, [onWords])
  const brainstormId = target?.brainstormId ?? null
  const queryId = target?.queryId ?? null
  const galleryAngles = target?.galleryAngles ?? null
  // Retry asks the Gallery again by starting its run again.
  const [galleryRun, setGalleryRun] = useState(0)
  const viewReady = view?.query.id === queryId

  const show = useCallback((read: QueryView) => {
    // Takes are only ever added: a view read before a batch landed keeps the takes already shown.
    const current = shown.current
    const next =
      current?.query.id === read.query.id && current.gallery.length > read.gallery.length
        ? { ...read, gallery: current.gallery }
        : read
    const said = announcementOf(shown.current, next)
    if (said !== null) setAnnouncement(said)
    shown.current = next
    seen.set(next.query.id, next)
    setView(next)
  }, [])

  const refuse = useCallback((key: PartKey, error: unknown) => {
    const code = refusalOf(error)
    const sentence = code === null ? sentenceOf(error) : REFUSAL_SENTENCES[code]
    telemetry.degraded('brainstorm', 'part refused', { part: key.part, code })
    setRefusals((before) => new Map([...before, [keyOf(key), sentence]]))
    setAnnouncement(sentence)
  }, [])

  // Expand the base query whenever it changes; a move elsewhere stops the last expansion.
  useEffect(() => {
    if (brainstormId === null || queryId === null) return undefined
    const stop = new AbortController()
    shown.current = seen.get(queryId) ?? null
    setView(shown.current)
    setRefusals(new Map())
    void Expansion.run(
      api,
      { brainstormId, queryId },
      {
        signal: stop.signal,
        current: () => shown.current,
        onView: (next) => {
          show(next)
          wordsArrived.current?.()
        },
        onRefusal: refuse,
      },
    ).catch((error: unknown) => {
      if (!stop.signal.aborted) refuse({ queryId, part: 'directions' }, error)
    })
    return () => stop.abort()
  }, [api, brainstormId, queryId, show, refuse])

  // Fill the Gallery while it is shown, once the base query is read; a move or a slider change
  // stops the last run (spec, Gallery view).
  useEffect(() => {
    if (queryId === null || galleryAngles === null || !viewReady) return undefined
    const stop = new AbortController()
    telemetry.trace('brainstorm', 'filling the Gallery', {
      queryId,
      angles: galleryAngles,
      run: galleryRun,
    })
    void Gallery.run(
      api,
      { queryId, angles: galleryAngles },
      {
        signal: stop.signal,
        onTakes: (pictures) => {
          const current = shown.current
          if (current?.query.id === queryId) show(Fold.gallery(current, pictures))
          wordsArrived.current?.()
        },
        onRefusal: refuse,
      },
    )
    return () => stop.abort()
  }, [api, queryId, galleryAngles, viewReady, galleryRun, show, refuse])

  const readPictures = useCallback(async () => {
    const current = shown.current
    if (current === null) return
    try {
      const statuses = await api.pictureStatuses(current.query.id)
      if (shown.current?.query.id === current.query.id) show(Fold.statuses(shown.current, statuses))
    } catch (error) {
      telemetry.degraded('brainstorm', 'picture states could not be read', { error })
    }
  }, [api, show])

  // Every 2 s while a picture is in flight.
  const flying = view !== null && picturesOf(view).some(inFlight)
  const now = useTick(flying ? VIEW_POLL_MS : null)
  useEffect(() => {
    if (!flying) return undefined
    const timer = setInterval(() => void readPictures(), VIEW_POLL_MS)
    return () => clearInterval(timer)
  }, [flying, readPictures])

  /** Ask for a part again (Retry), more directions, or a shuffled lens. */
  const rewrite = useCallback(
    async (key: PartKey, ask: () => Promise<unknown>) => {
      setRefusals((before) => without(before, keyOf(key)))
      try {
        await ask()
      } catch (error) {
        refuse(key, error)
      }
      if (queryId !== null) show(await api.view(queryId))
      wordsArrived.current?.()
    },
    [api, queryId, refuse, show],
  )

  return {
    view,
    announcement,
    waitingForWorker: view !== null && waitingForWorker(view, now),
    /** A part's refusal in place, if it was refused. */
    refusalOf: (key: PartKey): string | null => refusals.get(keyOf(key)) ?? null,
    retry: async (key: PartKey) => {
      const part: PartName = key.part
      if (part === 'gallery') {
        setRefusals((before) => without(before, keyOf(key)))
        setGalleryRun((run) => run + 1)
        return
      }
      await rewrite(key, () => {
        if (part === 'directions') return api.writeDirections(key.queryId)
        if (part === 'ideas') return api.writeIdeas(key.queryId)
        return api.writePictures(key.queryId, part)
      })
    },
    moreDirections: () =>
      queryId === null
        ? Promise.resolve()
        : rewrite({ queryId, part: 'directions' }, () => api.moreDirections(queryId)),
    shuffle: (lens: Lens) =>
      queryId === null
        ? Promise.resolve()
        : rewrite({ queryId, part: lens }, () => api.shuffle(queryId, lens)),
    makePicture: async (pictureId: string) => {
      try {
        await api.retryPicture(pictureId)
      } catch (error) {
        const code = refusalOf(error)
        setAnnouncement(code === null ? sentenceOf(error) : REFUSAL_SENTENCES[code])
      }
      await readPictures()
    },
    readPictures,
    /** Read the base query again (after a save, an unsave or a picture made again). */
    reread: async () => {
      if (queryId === null) return
      try {
        show(await api.view(queryId))
      } catch (error) {
        telemetry.degraded('brainstorm', 'the base query could not be read again', { error })
      }
    },
  }
}
