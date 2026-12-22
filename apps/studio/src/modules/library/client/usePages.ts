// Pages that grow (information-architecture.md, Library): the route reads the first page, and each next one joins it
// when asked. The first page read again with the same end keeps the pages after it, so opening a work far down never
// folds the page up under the reader.
import { useState } from 'react'
import type { ApiResult } from '../../../client/api'

type Page = { readonly next: string | null }

export const usePages = <P extends Page>(
  first: P,
  read: (cursor: string) => Promise<ApiResult<P>>,
) => {
  const [grown, setGrown] = useState<{ after: string | null; more: ReadonlyArray<P> }>({
    after: first.next,
    more: [],
  })
  const [reading, setReading] = useState(false)
  const [unread, setUnread] = useState(false)
  const kept = grown.after === first.next
  if (!kept) setGrown({ after: first.next, more: [] })
  const pages = kept ? [first, ...grown.more] : [first]
  const next = pages.at(-1)?.next ?? null

  const showMore = async () => {
    if (next === null || reading) return
    setReading(true)
    setUnread(false)
    const result = await read(next)
    setReading(false)
    if (!result.ok) {
      setUnread(true)
      return
    }
    const page = result.value
    setGrown((current) =>
      current.after === first.next ? { ...current, more: [...current.more, page] } : current,
    )
  }
  return { pages, next, reading, unread, showMore }
}
