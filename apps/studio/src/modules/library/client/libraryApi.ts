import { z } from 'zod'
// The Library's calls (public-api.md, Library): a page of the team's finished assets, and one asset by its id.
import { type ApiResult, callDecoded } from '../../../client/api'
import {
  LIBRARY_KINDS,
  decodeLibraryItem,
  decodeLibraryPage,
  type LibraryItem,
  type LibraryKind,
  type LibraryPage,
} from '../../../shared/library'

/** Under the API base, which `callDecoded` adds. */
const ITEMS = '/library/items'

/** What the page is filtered by, as the address holds it. */
export type LibraryFilter = {
  readonly kind?: LibraryKind | undefined
  readonly words?: string | undefined
}

/** The Library’s address: the selected asset, and the kind and words it is filtered by. */
export const librarySearch = z.object({
  item: z.string().max(120).optional(),
  kind: z.enum(LIBRARY_KINDS).optional(),
  words: z.string().max(200).optional(),
})

export type LibraryApi = {
  readonly page: (filter: LibraryFilter, cursor?: string) => Promise<ApiResult<LibraryPage>>
  readonly item: (id: string) => Promise<ApiResult<LibraryItem>>
}

export const libraryApi: LibraryApi = {
  page: (filter, cursor) => {
    const query = new URLSearchParams()
    if (filter.kind) query.set('kind', filter.kind)
    if (filter.words?.trim()) query.set('words', filter.words.trim())
    if (cursor) query.set('cursor', cursor)
    const text = query.toString()
    return callDecoded(text ? `${ITEMS}?${text}` : ITEMS, decodeLibraryPage)
  },
  item: (id) => callDecoded(`${ITEMS}/${encodeURIComponent(id)}`, decodeLibraryItem),
}

/** The first page for the route's loader; a refusal is the route's error. */
export const loadLibrary = async (filter: LibraryFilter): Promise<LibraryPage> => {
  const result = await libraryApi.page(filter)
  if (!result.ok) throw new Error(result.error.error)
  return result.value
}
