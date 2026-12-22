// Explore's calls (public-api.md, Library): a page of the team's work as bursts, and one work by its id.
import { z } from 'zod'
import { type ApiResult, callDecoded } from '../../../client/api'
import {
  LIBRARY_KINDS,
  decodeLibraryItem,
  type LibraryItem,
  type LibraryKind,
} from '../../../shared/library'
import { decodeLibraryBurstPage, type LibraryBurstPage } from '../../../shared/libraryBursts'

/** What the wall is filtered by, as the address holds it. */
export type ExploreFilter = {
  readonly kind?: LibraryKind | undefined
  readonly words?: string | undefined
  /** A member's id: only what they made. */
  readonly maker?: string | undefined
}

/** Explore’s address: the open work, and what the wall is filtered by. */
export const exploreSearch = z.object({
  item: z.string().max(120).optional(),
  kind: z.enum(LIBRARY_KINDS).optional(),
  words: z.string().max(200).optional(),
  maker: z.string().max(64).optional(),
})

export type ExploreApi = {
  readonly bursts: (
    filter: ExploreFilter,
    cursor?: string,
    limit?: number,
  ) => Promise<ApiResult<LibraryBurstPage>>
  readonly item: (id: string) => Promise<ApiResult<LibraryItem>>
}

/** How many stacks a page of the wall holds. */
const STACKS_PER_PAGE = 40

export const exploreApi: ExploreApi = {
  bursts: (filter, cursor, limit = STACKS_PER_PAGE) => {
    const query = new URLSearchParams()
    if (filter.kind) query.set('kind', filter.kind)
    if (filter.maker) query.set('maker', filter.maker)
    if (filter.words?.trim()) query.set('words', filter.words.trim())
    if (cursor) query.set('cursor', cursor)
    query.set('limit', String(limit))
    return callDecoded(`/library/bursts?${query.toString()}`, decodeLibraryBurstPage)
  },
  item: (id) => callDecoded(`/library/items/${encodeURIComponent(id)}`, decodeLibraryItem),
}

/** A page of the wall; the first is the route's, whose refusal is the route's error. */
export const loadWall = async (
  filter: ExploreFilter,
  limit?: number,
): Promise<LibraryBurstPage> => {
  const result = await exploreApi.bursts(filter, undefined, limit)
  if (!result.ok) throw new Error(result.error.error)
  return result.value
}
