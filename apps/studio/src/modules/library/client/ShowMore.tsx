// The end of a grown list: Show more, and why the next page is not there. With `whenNear`, scrolling close to it asks
// by itself; after a failed read only the button does.
import { useEffect, useRef } from 'react'
import { Pill } from '../../../design/controls'

const NEAR = '900px'

export const ShowMore = ({
  reading,
  unread,
  whenNear = false,
  onMore,
}: {
  reading: boolean
  unread: boolean
  whenNear?: boolean
  onMore: () => void
}) => {
  const end = useRef<HTMLDivElement>(null)
  const ask = useRef(onMore)
  useEffect(() => {
    ask.current = onMore
  }, [onMore])
  const asks = whenNear && !reading && !unread
  useEffect(() => {
    if (!asks || !end.current || typeof IntersectionObserver === 'undefined') return undefined
    const observer = new IntersectionObserver(
      (entries) => {
        if (entries.some((entry) => entry.isIntersecting)) ask.current()
      },
      { rootMargin: `${NEAR} 0px` },
    )
    observer.observe(end.current)
    return () => observer.disconnect()
  }, [asks])
  return (
    <div className="library-more" ref={end}>
      <Pill variant="secondary" disabled={reading} onClick={onMore}>
        Show more
      </Pill>
      <output className="quiet">{unread ? 'The next page could not be read.' : ''}</output>
    </div>
  )
}
