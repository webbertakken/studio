// The browser tab carries the name of the page that shows (information-architecture.md, Navigation), so that tabs, the
// history and a screen reader tell the pages apart.
import { useEffect } from 'react'

const STUDIO = 'Studio'

/** Names the tab after a page, or after the studio alone when the page has no name. */
export const useTabName = (page: string | undefined): void => {
  useEffect(() => {
    document.title = page ? `${page} · ${STUDIO}` : STUDIO
  }, [page])
}
