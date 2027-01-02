// The end of a grown list: Show more, and why the next page is not there. With `growsFrom`, scrolling close to it asks
// by itself; after a failed read only the button does.
import { useEffect, useRef } from 'react'
import { Pill } from './controls'

const NEAR = '900px'

export const ShowMore = ({
  reading,
  unread,
  growsFrom,
  onMore,
}: {
  reading: boolean
  unread: boolean
  /** How much the list holds now, for one that asks by itself as its end comes near. */
  growsFrom?: number
  onMore: () => void
}) => {
  const end = useRef<HTMLDivElement>(null)
  const ask = useRef(onMore)
  useEffect(() => {
    ask.current = onMore
  }, [onMore])
  const asksFrom = reading || unread ? undefined : growsFrom
  // An observer tells only what changes, and a page may join before it looks again: after each one it starts anew.
  useEffect(() => {
    if (asksFrom === undefined || !end.current) return undefined
    if (typeof IntersectionObserver === 'undefined') return undefined
    const observer = new IntersectionObserver(
      (entries) => {
        if (entries.some((entry) => entry.isIntersecting)) ask.current()
      },
      { rootMargin: `${NEAR} 0px` },
    )
    observer.observe(end.current)
    return () => observer.disconnect()
  }, [asksFrom])
  return (
    <div className="show-more" ref={end}>
      <Pill variant="secondary" disabled={reading} onClick={onMore}>
        Show more
      </Pill>
      <output className="quiet">{unread ? 'The next page could not be read.' : ''}</output>
    </div>
  )
}
