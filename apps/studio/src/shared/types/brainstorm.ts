/**
 * Brainstorming's views (docs/specs/015-studio/brainstorming.md): a brainstorm, its tree of
 * queries, the ideas under its directions, its pictures, pins and saved resources. Shared by the
 * Worker routes, the studio page and the CLI; every answer is read through `BrainstormAnswer`.
 *
 * A kind, a slot or a state is a list a newer server can grow: a list answer drops the element
 * that holds a newer one (logged once), and a single answer holding one is refused.
 */

import {
  DEFAULT_GALLERY_ANGLES,
  galleryAngleCountOf,
  type GalleryAngleCount,
} from '../brainstorm/limits'
import { Codec, Result, Tolerant, type Decoder, memberOf } from '../kernel'

const QUERY_KINDS = ['root', 'broaden', 'stepBack', 'deepen', 'typed'] as const
export type QueryKind = (typeof QUERY_KINDS)[number]

/** The kinds the studio writes for a base query: a direction's kind. */
const DIRECTION_KINDS = ['broaden', 'stepBack', 'deepen'] as const
export type DirectionKind = (typeof DIRECTION_KINDS)[number]

/** A set's directions, in their fixed order (spec, Words). */
export const DIRECTION_ORDER: ReadonlyArray<DirectionKind> = [
  'broaden',
  'stepBack',
  'deepen',
  'deepen',
]

const PART_STATES = ['idle', 'writing', 'done', 'failed'] as const
export type PartState = (typeof PART_STATES)[number]

/**
 * The parts of a query's expansion, each written once (spec, Expanding a query), and its Gallery,
 * written a batch of angles at a time (spec, Gallery view).
 */
const PARTS = ['directions', 'wide', 'deep', 'ideas', 'gallery'] as const
export type PartName = (typeof PARTS)[number]

export type Part = { readonly state: PartState; readonly error: string | null }

export const LENSES = ['wide', 'deep'] as const
export type Lens = (typeof LENSES)[number]

const PICTURE_SLOTS = ['wide', 'deep', 'idea', 'gallery'] as const
export type PictureSlot = (typeof PICTURE_SLOTS)[number]

const PICTURE_STATES = ['queued', 'running', 'done', 'failed', 'superseded'] as const
export type PictureState = (typeof PICTURE_STATES)[number]

/** The views of one canvas (spec, The canvas). */
export const BRAINSTORM_VIEWS = ['map', 'list', 'gallery'] as const
export type BrainstormView = (typeof BRAINSTORM_VIEWS)[number]

export const PICTURE_STYLE_IDS = ['illustration', 'photo', 'sketch', 'render3d'] as const
export type PictureStyle = (typeof PICTURE_STYLE_IDS)[number]

export const SAVED_KINDS = ['picture', 'idea'] as const
export type SavedKind = (typeof SAVED_KINDS)[number]

/** Every refusal a Brainstorming route names (spec, States and errors). */
const BRAINSTORM_REFUSALS = [
  'invalidQuery',
  'brainstormLimit',
  'queryLimit',
  'pictureLimit',
  'noPictureModel',
  'partNotReady',
  'wordsBudgetSpent',
  'wordsTooFast',
  'wordsUnreadable',
  'wordsNotConfigured',
] as const
export type BrainstormRefusalCode = (typeof BRAINSTORM_REFUSALS)[number]

export type BrainstormSummary = {
  readonly id: string
  readonly title: string
  readonly updatedAt: string
}

type QueryParts = {
  readonly directions: Part
  readonly wide: Part
  readonly deep: Part
  readonly ideas: Part
  readonly gallery: Part
}

export type BrainstormQuery = {
  readonly id: string
  readonly brainstormId: string
  readonly parentId: string | null
  readonly kind: QueryKind
  readonly title: string
  readonly text: string
  readonly setIndex: number
  readonly position: number
  readonly parts: QueryParts
}

export type BrainstormPicture = {
  readonly id: string
  readonly queryId: string
  readonly slot: PictureSlot
  readonly position: number
  /** What the picture is a solution through: two to four words. */
  readonly direction: string
  /** The model's prompt, without the style's words. */
  readonly prompt: string
  readonly state: PictureState
  readonly error: string | null
  /** Where its picture is served from (authenticated), once it is done. */
  readonly imagePath: string | null
  readonly saved: boolean
  /** When it was last queued (ISO-8601 UTC). */
  readonly queuedAt: string
}

export type PictureStatus = Pick<BrainstormPicture, 'id' | 'state' | 'error' | 'imagePath'>

export type BrainstormIdea = {
  readonly id: string
  readonly queryId: string
  readonly position: number
  readonly title: string
  readonly body: string
  readonly picture: BrainstormPicture | null
  readonly saved: boolean
}

export type BrainstormPin = {
  readonly id: string
  readonly queryId: string
  readonly view: BrainstormView
  readonly text: string
  readonly directionTitles: ReadonlyArray<string>
}

export type SavedResource =
  | { readonly id: string; readonly kind: 'picture'; readonly picture: BrainstormPicture }
  | {
      readonly id: string
      readonly kind: 'idea'
      readonly idea: BrainstormIdea
      /** The direction the idea belongs to. */
      readonly queryId: string
    }

/** A brainstorm as the page opens it. */
export type BrainstormDetail = {
  readonly id: string
  readonly title: string
  readonly rootQueryId: string
  readonly focusQueryId: string
  readonly pictureStyle: PictureStyle
  readonly pictureModelId: string | null
  /** The Gallery slider's count (spec, Gallery view). */
  readonly galleryAngles: GalleryAngleCount
  readonly queryCount: number
  readonly pins: ReadonlyArray<BrainstormPin>
  readonly saved: ReadonlyArray<SavedResource>
}

export type DirectionView = BrainstormQuery & { readonly ideas: ReadonlyArray<BrainstormIdea> }

export type TrailStep = { readonly id: string; readonly title: string }

/** A base query with everything shown around it. */
export type QueryView = {
  readonly query: BrainstormQuery
  /** Root first, the query itself last. */
  readonly trail: ReadonlyArray<TrailStep>
  /** Every set, by `setIndex`, then `position`. */
  readonly directions: ReadonlyArray<DirectionView>
  /** The operator's own child queries. */
  readonly typed: ReadonlyArray<BrainstormQuery>
  /** The solution pictures: slots `wide` and `deep`. */
  readonly pictures: ReadonlyArray<BrainstormPicture>
  /** The Gallery's takes, slot `gallery`, by position: an angle's two takes side by side. */
  readonly gallery: ReadonlyArray<BrainstormPicture>
}

export type PictureModelOption = { readonly id: string; readonly displayName: string }

export type WordsBudget = {
  readonly day: string
  readonly spentNeurons: number
  readonly budgetNeurons: number
}

const nullableString = Codec.nullable(Codec.string)

const part: Decoder<Part> = Codec.object({
  state: Codec.growable(PART_STATES),
  error: nullableString,
})

const queryFields = {
  id: Codec.string,
  brainstormId: Codec.string,
  parentId: nullableString,
  kind: Codec.growable(QUERY_KINDS),
  title: Codec.string,
  text: Codec.string,
  setIndex: Codec.number,
  position: Codec.number,
  parts: Codec.object({ directions: part, wide: part, deep: part, ideas: part, gallery: part }),
}

const brainstormQuery: Decoder<BrainstormQuery> = Codec.object(queryFields)

const brainstormPicture: Decoder<BrainstormPicture> = Codec.object({
  id: Codec.string,
  queryId: Codec.string,
  slot: Codec.growable(PICTURE_SLOTS),
  position: Codec.number,
  direction: Codec.string,
  prompt: Codec.string,
  state: Codec.growable(PICTURE_STATES),
  error: nullableString,
  imagePath: nullableString,
  saved: Codec.boolean,
  queuedAt: Codec.string,
})

const pictureStatus: Decoder<PictureStatus> = Codec.object({
  id: Codec.string,
  state: Codec.growable(PICTURE_STATES),
  error: nullableString,
  imagePath: nullableString,
})

const brainstormIdea: Decoder<BrainstormIdea> = Codec.object({
  id: Codec.string,
  queryId: Codec.string,
  position: Codec.number,
  title: Codec.string,
  body: Codec.string,
  picture: Tolerant.fallback(Codec.nullable(brainstormPicture), null, 'brainstorm picture'),
  saved: Codec.boolean,
})

const directionView: Decoder<DirectionView> = Codec.object({
  ...queryFields,
  ideas: Tolerant.list(brainstormIdea, 'brainstorm idea'),
})

const brainstormPin: Decoder<BrainstormPin> = Codec.object({
  id: Codec.string,
  queryId: Codec.string,
  view: Codec.growable(BRAINSTORM_VIEWS),
  text: Codec.string,
  directionTitles: Codec.array(Codec.string),
})

const savedPicture = Codec.object({
  id: Codec.string,
  kind: Codec.literal('picture'),
  picture: brainstormPicture,
})

const savedIdea = Codec.object({
  id: Codec.string,
  kind: Codec.literal('idea'),
  idea: brainstormIdea,
  queryId: Codec.string,
})

/** A saved resource, read by its kind; a newer kind is flagged so a list drops it. */
const savedResource: Decoder<SavedResource> = (value) => {
  const head = Codec.object({ kind: Codec.growable(SAVED_KINDS) })(value)
  if (!head.ok) return head
  return head.value.kind === 'picture' ? savedPicture(value) : savedIdea(value)
}

/** One of the slider's counts. */
const galleryAngles: Decoder<GalleryAngleCount> = (value) => {
  const count = galleryAngleCountOf(value)
  return count === null
    ? Result.fail({ message: 'Expected 16, 24 or 32 angles' })
    : Result.ok(count)
}

const brainstormDetail: Decoder<BrainstormDetail> = Codec.object({
  id: Codec.string,
  title: Codec.string,
  rootQueryId: Codec.string,
  focusQueryId: Codec.string,
  pictureStyle: Tolerant.fallback(
    Codec.growable(PICTURE_STYLE_IDS),
    'illustration',
    'picture style',
  ),
  pictureModelId: nullableString,
  galleryAngles: Tolerant.fallback(galleryAngles, DEFAULT_GALLERY_ANGLES, 'gallery angles'),
  queryCount: Codec.number,
  pins: Tolerant.list(brainstormPin, 'brainstorm pin'),
  saved: Tolerant.list(savedResource, 'saved resource'),
})

const queryView: Decoder<QueryView> = Codec.object({
  query: brainstormQuery,
  trail: Codec.array(Codec.object({ id: Codec.string, title: Codec.string })),
  directions: Tolerant.list(directionView, 'brainstorm direction'),
  typed: Tolerant.list(brainstormQuery, 'typed query'),
  pictures: Tolerant.list(brainstormPicture, 'brainstorm picture'),
  gallery: Tolerant.list(brainstormPicture, 'gallery take'),
})

const partState = Codec.growable(PART_STATES)

/** A refusal's body: its sentence and, for a named refusal, its code. */
export type BrainstormRefusal = { readonly error: string; readonly code: string | null }

export const readBrainstormRefusal = (value: unknown): BrainstormRefusal => {
  const decoded = Codec.object({
    error: Codec.string,
    code: Codec.optional(Codec.string),
  })(value)
  return decoded.ok
    ? { error: decoded.value.error, code: decoded.value.code ?? null }
    : { error: 'The studio refused the request', code: null }
}

/** A known refusal code, or null. */
export const refusalCodeOf = (code: string | null): BrainstormRefusalCode | null =>
  memberOf(BRAINSTORM_REFUSALS, code)

/** What the Brainstorming routes answer, by what each carries. */
export const BrainstormAnswer = {
  summaries: Codec.object({
    brainstorms: Codec.array(
      Codec.object({ id: Codec.string, title: Codec.string, updatedAt: Codec.string }),
    ),
  }),
  brainstorm: Codec.object({ brainstorm: brainstormDetail }),
  query: Codec.object({ query: brainstormQuery }),
  view: Codec.object({ view: queryView }),
  pictureStatuses: Codec.object({ pictures: Tolerant.list(pictureStatus, 'picture status') }),
  directions: Codec.object({
    state: partState,
    directions: Tolerant.list(brainstormQuery, 'brainstorm direction'),
  }),
  pictures: Codec.object({
    state: partState,
    pictures: Tolerant.list(brainstormPicture, 'brainstorm picture'),
  }),
  ideas: Codec.object({
    state: partState,
    ideas: Tolerant.list(brainstormIdea, 'brainstorm idea'),
  }),
  /** The Gallery's takes so far, the batch just written among them. */
  angles: Codec.object({
    state: partState,
    pictures: Tolerant.list(brainstormPicture, 'gallery take'),
  }),
  picture: Codec.object({ picture: brainstormPicture }),
  focus: Codec.object({ superseded: Codec.number }),
  pin: Codec.object({ pin: brainstormPin }),
  saved: Codec.object({ saved: savedResource }),
  ok: Codec.object({ ok: Codec.literal(true) }),
  warm: Codec.object({ queued: Codec.number }),
  models: Codec.object({
    models: Codec.array(Codec.object({ id: Codec.string, displayName: Codec.string })),
    defaultModelId: nullableString,
  }),
  budget: Codec.object({
    day: Codec.string,
    spentNeurons: Codec.number,
    budgetNeurons: Codec.number,
  }),
} as const
