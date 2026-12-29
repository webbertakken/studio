/**
 * Brainstorm's calls from the page (docs/specs/008-brainstorm/brainstorming.md), through the member's session
 * cookie. Every answer is read through `BrainstormAnswer`; a refusal throws a `BrainstormRefusalError` carrying its
 * code, so the page can name it in place.
 */

import { UNREACHABLE } from '../../../client/api'
import type { ExpansionApi } from '../../../shared/brainstorm/expansion'
import type { GalleryApi } from '../../../shared/brainstorm/gallery'
import type { GalleryAngleCount } from '../../../shared/brainstorm/limits'
import { messageOf } from '../../../shared/kernel'
import { type Decoder, describeDecodeFailure } from '../../../shared/kernel/fabric/codec/Decoder'
import { telemetry } from '../../../shared/telemetry'
import {
  BrainstormAnswer,
  readBrainstormRefusal,
  refusalCodeOf,
  type BrainstormDetail,
  type BrainstormIdea,
  type BrainstormPicture,
  type BrainstormPin,
  type BrainstormQuery,
  type BrainstormRefusalCode,
  type BrainstormSummary,
  type BrainstormView,
  type Lens,
  type PictureModelOption,
  type PictureStatus,
  type PictureStyle,
  type SavedKind,
  type SavedResource,
  type WordsBudget,
} from '../../../shared/types/brainstorm'

const BRAINSTORM_API = '/api/v1/brainstorm'

/** A route's refusal: its HTTP status, its named code (when it has one) and its sentence. */
export class BrainstormRefusalError extends Error {
  readonly status: number
  readonly code: BrainstormRefusalCode | null

  constructor(status: number, code: BrainstormRefusalCode | null, message: string) {
    super(message)
    this.name = 'BrainstormRefusalError'
    this.status = status
    this.code = code
  }
}

/** The refusal's code, when an error is a named refusal. */
export const refusalOf = (error: unknown): BrainstormRefusalCode | null =>
  error instanceof BrainstormRefusalError ? error.code : null

const parsedBody = async (response: Response): Promise<unknown> => response.json().catch(() => null)

/** The answer read by its decoder; one that does not read is an error naming what it was. */
const requireDecodedBody = async <T>(
  response: Response,
  decoder: Decoder<T>,
  what: string,
): Promise<T> => {
  const decoded = decoder(await parsedBody(response))
  if (decoded.ok) return decoded.value
  throw new Error(`${what} could not be read: ${describeDecodeFailure(decoded.violation)}`)
}

const answer = async <T>(response: Response, decoder: Decoder<T>, what: string): Promise<T> => {
  if (!response.ok) {
    const body: unknown = await parsedBody(response)
    const refusal = readBrainstormRefusal(body)
    throw new BrainstormRefusalError(
      response.status,
      refusalCodeOf(refusal.code),
      body === null ? `HTTP ${response.status}` : refusal.error,
    )
  }
  return requireDecodedBody(response, decoder, what)
}

export type BrainstormApi = ExpansionApi &
  GalleryApi & {
    readonly list: () => Promise<ReadonlyArray<BrainstormSummary>>
    readonly start: (
      query: string,
      choice?: { readonly pictureStyle?: PictureStyle; readonly pictureModelId?: string | null },
    ) => Promise<BrainstormDetail>
    readonly get: (id: string) => Promise<BrainstormDetail>
    readonly change: (
      id: string,
      change: {
        readonly pictureStyle?: PictureStyle
        readonly pictureModelId?: string | null
        readonly galleryAngles?: GalleryAngleCount
      },
    ) => Promise<BrainstormDetail>
    readonly remove: (id: string) => Promise<void>
    readonly ask: (brainstormId: string, parentId: string, text: string) => Promise<BrainstormQuery>
    readonly pictureStatuses: (queryId: string) => Promise<ReadonlyArray<PictureStatus>>
    readonly moreDirections: (queryId: string) => Promise<ReadonlyArray<BrainstormQuery>>
    readonly shuffle: (queryId: string, lens: Lens) => Promise<ReadonlyArray<BrainstormPicture>>
    readonly ideas: (queryId: string) => Promise<ReadonlyArray<BrainstormIdea>>
    readonly retryPicture: (pictureId: string) => Promise<BrainstormPicture>
    readonly pin: (
      brainstormId: string,
      queryId: string,
      view: BrainstormView,
    ) => Promise<BrainstormPin>
    readonly unpin: (pinId: string) => Promise<void>
    readonly save: (brainstormId: string, kind: SavedKind, refId: string) => Promise<SavedResource>
    readonly unsave: (savedId: string) => Promise<void>
    readonly models: () => Promise<{
      readonly models: ReadonlyArray<PictureModelOption>
      readonly defaultModelId: string | null
    }>
    readonly budget: () => Promise<WordsBudget>
    /** Ask the workers to load the picture model; answers how many warm-up jobs were queued. */
    readonly warm: () => Promise<number>
  }

/** The studio's answer; one that never came is an error in the studio's words, not the browser's. */
const reach = async (path: string, init: RequestInit = {}): Promise<Response> => {
  try {
    return await fetch(`${BRAINSTORM_API}${path}`, { ...init, credentials: 'same-origin' })
  } catch (error) {
    telemetry.transient('brainstorm', 'request failed', { path, error })
    throw new Error(UNREACHABLE.error, { cause: error })
  }
}

const get = <T>(path: string, decoder: Decoder<T>, what: string) =>
  reach(path).then((response) => answer(response, decoder, what))
const send = <T>(method: string, path: string, body: unknown, decoder: Decoder<T>, what: string) =>
  reach(path, {
    method,
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(body),
  }).then((response) => answer(response, decoder, what))
const encoded = encodeURIComponent

export function createBrainstormApi(): BrainstormApi {
  return {
    list: async () =>
      (await get('/brainstorms', BrainstormAnswer.summaries, 'The brainstorms')).brainstorms,
    start: async (query, choice = {}) =>
      (
        await send(
          'POST',
          '/brainstorms',
          { query, ...choice },
          BrainstormAnswer.brainstorm,
          'The new brainstorm',
        )
      ).brainstorm,
    get: async (id) =>
      (await get(`/brainstorms/${encoded(id)}`, BrainstormAnswer.brainstorm, 'The brainstorm'))
        .brainstorm,
    change: async (id, change) =>
      (
        await send(
          'PATCH',
          `/brainstorms/${encoded(id)}`,
          change,
          BrainstormAnswer.brainstorm,
          'The brainstorm',
        )
      ).brainstorm,
    remove: async (id) => {
      await send('DELETE', `/brainstorms/${encoded(id)}`, {}, BrainstormAnswer.ok, 'The deletion')
    },
    focus: (brainstormId, queryId) =>
      send(
        'POST',
        `/brainstorms/${encoded(brainstormId)}/focus`,
        { queryId },
        BrainstormAnswer.focus,
        'The focus',
      ),
    ask: async (brainstormId, parentId, text) =>
      (
        await send(
          'POST',
          `/brainstorms/${encoded(brainstormId)}/queries`,
          { parentId, text },
          BrainstormAnswer.query,
          'The query',
        )
      ).query,
    view: async (queryId) =>
      (await get(`/queries/${encoded(queryId)}`, BrainstormAnswer.view, 'The query view')).view,
    pictureStatuses: async (queryId) =>
      (
        await get(
          `/queries/${encoded(queryId)}/pictures`,
          BrainstormAnswer.pictureStatuses,
          'The picture states',
        )
      ).pictures,
    writeDirections: (queryId) =>
      send(
        'POST',
        `/queries/${encoded(queryId)}/directions`,
        {},
        BrainstormAnswer.directions,
        'The directions',
      ),
    moreDirections: async (queryId) =>
      (
        await send(
          'POST',
          `/queries/${encoded(queryId)}/directions`,
          { more: true },
          BrainstormAnswer.directions,
          'More directions',
        )
      ).directions,
    writePictures: (queryId, lens) =>
      send(
        'POST',
        `/queries/${encoded(queryId)}/pictures`,
        { lens },
        BrainstormAnswer.pictures,
        'The pictures',
      ),
    writeAngles: (queryId, angles) =>
      send(
        'POST',
        `/queries/${encoded(queryId)}/angles`,
        { angles },
        BrainstormAnswer.angles,
        'The angles',
      ),
    shuffle: async (queryId, lens) =>
      (
        await send(
          'POST',
          `/queries/${encoded(queryId)}/pictures`,
          { lens, again: true },
          BrainstormAnswer.pictures,
          'The shuffled pictures',
        )
      ).pictures,
    writeIdeas: (queryId) =>
      send('POST', `/queries/${encoded(queryId)}/ideas`, {}, BrainstormAnswer.ideas, 'The ideas'),
    ideas: async (queryId) =>
      (
        await send(
          'POST',
          `/queries/${encoded(queryId)}/ideas`,
          {},
          BrainstormAnswer.ideas,
          'The ideas',
        )
      ).ideas,
    retryPicture: async (pictureId) =>
      (
        await send(
          'POST',
          `/pictures/${encoded(pictureId)}/retry`,
          {},
          BrainstormAnswer.picture,
          'The picture',
        )
      ).picture,
    pin: async (brainstormId, queryId, view) =>
      (
        await send(
          'POST',
          `/brainstorms/${encoded(brainstormId)}/pins`,
          { queryId, view },
          BrainstormAnswer.pin,
          'The pin',
        )
      ).pin,
    unpin: async (pinId) => {
      await send('DELETE', `/pins/${encoded(pinId)}`, {}, BrainstormAnswer.ok, 'The removed pin')
    },
    save: async (brainstormId, kind, refId) =>
      (
        await send(
          'POST',
          `/brainstorms/${encoded(brainstormId)}/saved`,
          { kind, refId },
          BrainstormAnswer.saved,
          'The saved resource',
        )
      ).saved,
    unsave: async (savedId) => {
      await send(
        'DELETE',
        `/saved/${encoded(savedId)}`,
        {},
        BrainstormAnswer.ok,
        'The removed resource',
      )
    },
    models: () => get('/models', BrainstormAnswer.models, 'The picture models'),
    budget: () => get('/words/budget', BrainstormAnswer.budget, "Today's words"),
    warm: async () =>
      (await send('POST', '/warm', {}, BrainstormAnswer.warm, 'The warm-up')).queued,
  }
}

/** An error's sentence, for a failure that is no named refusal. */
export const sentenceOf = (error: unknown): string => messageOf(error, 'Something went wrong')
