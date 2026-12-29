/**
 * Brainstorming's stored rows and how each reads as a view (docs/specs/015-studio/brainstorming.md;
 * migration 0080). A picture's state is never copied: it is read from its image job
 * (`graphicsJobs`, the same id, game id `brainstorm`) by a join, and mapped by `pictureStateOf`.
 */

import { moduleApi } from '../../../shared/apiPaths'
import { BRAINSTORM_GAME_ID } from '../../../shared/brainstorm/limits'
import type { PlayerUid } from '../../../shared/kernel'
import type {
  BrainstormPicture,
  BrainstormQuery,
  PartState,
  PictureSlot,
  PictureState,
  PictureStyle,
  QueryKind,
} from '../../../shared/types/brainstorm'

/** The slice of D1 the repository uses: statements and batches. */
export type BrainstormDatabase = Pick<D1Database, 'prepare' | 'batch'>

export type StoredBrainstorm = {
  readonly id: string
  readonly uid: PlayerUid
  readonly title: string
  readonly rootQueryId: string
  readonly focusQueryId: string
  readonly pictureStyle: PictureStyle
  readonly pictureModelId: string | null
  /** The Gallery slider's count as stored (migration 0084); read through `galleryAngleCountOf`. */
  readonly galleryAngles: number
  readonly createdAt: string
  readonly updatedAt: string
}

export type StoredQuery = {
  readonly id: string
  readonly brainstormId: string
  readonly uid: PlayerUid
  readonly parentId: string | null
  readonly kind: QueryKind
  readonly title: string
  readonly text: string
  readonly setIndex: number
  readonly position: number
  readonly directionsState: PartState
  readonly directionsError: string | null
  readonly wideState: PartState
  readonly wideError: string | null
  readonly deepState: PartState
  readonly deepError: string | null
  readonly ideasState: PartState
  readonly ideasError: string | null
  readonly galleryState: PartState
  readonly galleryError: string | null
  readonly createdAt: string
}

/** A new query: its parts start `idle`. */
export type NewQuery = Pick<
  StoredQuery,
  | 'id'
  | 'brainstormId'
  | 'uid'
  | 'parentId'
  | 'kind'
  | 'title'
  | 'text'
  | 'setIndex'
  | 'position'
  | 'createdAt'
>

/** A query just written, read as its stored row: its parts start `idle` (migration 0080). */
export const storedQueryOf = (query: NewQuery): StoredQuery => ({
  ...query,
  directionsState: 'idle',
  directionsError: null,
  wideState: 'idle',
  wideError: null,
  deepState: 'idle',
  deepError: null,
  ideasState: 'idle',
  ideasError: null,
  galleryState: 'idle',
  galleryError: null,
})

export type StoredIdea = {
  readonly id: string
  readonly brainstormId: string
  readonly uid: PlayerUid
  readonly queryId: string
  readonly position: number
  readonly title: string
  readonly body: string
  readonly pictureId: string | null
  readonly createdAt: string
}

export type StoredPicture = {
  readonly id: string
  readonly brainstormId: string
  readonly uid: PlayerUid
  readonly queryId: string
  readonly slot: PictureSlot
  readonly position: number
  readonly direction: string
  readonly prompt: string
  /** The prompt the model is given: the model's prompt and the style's words. */
  readonly fullPrompt: string
  readonly modelId: string
  readonly seed: number
  readonly createdAt: string
}

/** A picture with the state of its job. */
export type PictureRow = StoredPicture & {
  readonly jobStatus: string | null
  readonly jobError: string | null
  readonly jobQueuedAt: string | null
}

export type WordCallRow = {
  readonly id: string
  readonly uid: PlayerUid
  /** The UTC day, `YYYY-MM-DD`. */
  readonly day: string
  readonly call: string
  readonly model: string
  readonly ok: boolean
  readonly neurons: number
  readonly promptTokens: number
  readonly completionTokens: number
  readonly ms: number
  readonly createdAt: string
}

/** A picture just written, read as its row: its job queued now, or never queued. */
export const writtenPictureRowOf = (picture: StoredPicture, queued: boolean): PictureRow => ({
  ...picture,
  jobStatus: queued ? 'queued' : null,
  jobError: null,
  jobQueuedAt: null,
})

/** The error of a picture whose job was never queued (spec, Pictures). */
export const NEVER_QUEUED = 'never queued'

/** The `lastError` of a job set aside because its operator moved on (spec, Expanding a query). */
export const SUPERSEDED = 'Superseded'

/** A job's status read as a picture's state (blueprint A3). */
export const pictureStateOf = (
  jobStatus: string | null,
  jobError: string | null,
): { readonly state: PictureState; readonly error: string | null } => {
  switch (jobStatus) {
    case 'queued':
    case 'pending':
      return { state: 'queued', error: null }
    case 'claimed':
      return { state: 'running', error: null }
    case 'done':
      return { state: 'done', error: null }
    case 'failed':
      return jobError === SUPERSEDED
        ? { state: 'superseded', error: null }
        : { state: 'failed', error: jobError ?? 'failed' }
    case null:
    default:
      return { state: 'failed', error: NEVER_QUEUED }
  }
}

const D1_DATETIME = /^(\d{4}-\d{2}-\d{2}) (\d{2}:\d{2}:\d{2})$/

/** A D1 time (`YYYY-MM-DD HH:MM:SS` in UTC, or ISO-8601) as ISO-8601 UTC. */
export const isoOf = (value: string): string => {
  const match = D1_DATETIME.exec(value)
  return match ? `${match[1]}T${match[2]}.000Z` : value
}

/** Where a done picture is served from. */
const imagePathOf = (pictureId: string): string =>
  `${moduleApi('brainstorm')}/pictures/${pictureId}/image`

/** The R2 key of a picture: one unversioned object (spec, Pictures). */
export const pictureKeyOf = (pictureId: string): string =>
  `${BRAINSTORM_GAME_ID}/image/${pictureId}/latest.webp`

export const pictureViewOf = (row: PictureRow, saved: boolean): BrainstormPicture => {
  const { state, error } = pictureStateOf(row.jobStatus, row.jobError)
  return {
    id: row.id,
    queryId: row.queryId,
    slot: row.slot,
    position: row.position,
    direction: row.direction,
    prompt: row.prompt,
    state,
    error,
    imagePath: state === 'done' ? imagePathOf(row.id) : null,
    saved,
    queuedAt: row.jobQueuedAt === null ? row.createdAt : isoOf(row.jobQueuedAt),
  }
}

/**
 * The pictures of a query's lenses as their grids show them: per lens, the last written set (one
 * write shares one `createdAt`). A saved picture of an earlier set stays in Saved resources only.
 */
export const currentLenses = <T extends Pick<StoredPicture, 'slot' | 'createdAt'>>(
  rows: ReadonlyArray<T>,
): T[] =>
  rows.filter((row) => {
    if (row.slot === 'idea' || row.slot === 'gallery') return false
    const latest = rows
      .filter((other) => other.slot === row.slot)
      .reduce((last, other) => (other.createdAt > last ? other.createdAt : last), '')
    return row.createdAt === latest
  })

/** A query's Gallery takes, by position: each angle's two side by side (spec, Gallery view). */
export const takesOf = <T extends Pick<StoredPicture, 'slot' | 'queryId' | 'position'>>(
  rows: ReadonlyArray<T>,
  queryId: string,
): T[] =>
  rows
    .filter((row) => row.slot === 'gallery' && row.queryId === queryId)
    .toSorted((one, other) => one.position - other.position)

const partOf = (state: PartState, error: string | null) => ({ state, error })

export const queryViewOf = (row: StoredQuery): BrainstormQuery => ({
  id: row.id,
  brainstormId: row.brainstormId,
  parentId: row.parentId,
  kind: row.kind,
  title: row.title,
  text: row.text,
  setIndex: row.setIndex,
  position: row.position,
  parts: {
    directions: partOf(row.directionsState, row.directionsError),
    wide: partOf(row.wideState, row.wideError),
    deep: partOf(row.deepState, row.deepError),
    ideas: partOf(row.ideasState, row.ideasError),
    gallery: partOf(row.galleryState, row.galleryError),
  },
})

export const QUERY_COLUMNS =
  'id, brainstormId, uid, parentId, kind, title, text, setIndex, position, directionsState, directionsError, wideState, wideError, deepState, deepError, ideasState, ideasError, galleryState, galleryError, createdAt'

export const PICTURE_COLUMNS =
  'p.id, p.brainstormId, p.uid, p.queryId, p.slot, p.position, p.direction, p.prompt, p.fullPrompt, p.modelId, p.seed, p.createdAt, j.status AS jobStatus, j.lastError AS jobError, coalesce(j.queuedAt, j.updatedAt) AS jobQueuedAt'

export const PICTURE_JOIN = `FROM brainstormPictures p LEFT JOIN graphicsJobs j ON j.id = p.id AND j.gameId = '${BRAINSTORM_GAME_ID}'`

export const IDEA_COLUMNS =
  'id, brainstormId, uid, queryId, position, title, body, pictureId, createdAt'

/** A base query's directions (never its typed queries), as a subquery binding `uid, parentId`. */
export const DIRECTION_IDS =
  "SELECT id FROM brainstormQueries WHERE uid = ? AND parentId = ? AND kind != 'typed'"

/**
 * A picture row (`p`) owned by the bound uid. The unary `+` keeps SQLite from reading through the
 * owner index, which holds every picture the operator ever made: the query, id and job-state
 * indexes find the few rows a statement wants, and this filter keeps them the caller's own.
 */
export const OWNED_BY = '+p.uid = ?'

/** `?, ?, ?` for a list of values. */
export const placeholders = (count: number): string =>
  Array.from({ length: count }, () => '?').join(', ')
