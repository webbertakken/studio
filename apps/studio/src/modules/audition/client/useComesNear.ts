import { type RefObject, useEffect, useRef, useState } from 'react'

/** How far below or above the screen a part counts as near. */
const MARGIN = '300px'

/** Whether a part of the page has been near the screen yet; where the browser cannot tell, it has. */
export const useComesNear = <Part extends Element>(): readonly [
  RefObject<Part | null>,
  boolean,
] => {
  const part = useRef<Part>(null)
  const [isNear, setNear] = useState(() => typeof IntersectionObserver === 'undefined')
  useEffect(() => {
    if (isNear || part.current === null) return undefined
    const observer = new IntersectionObserver(
      (seen) => {
        if (seen.some((one) => one.isIntersecting)) setNear(true)
      },
      { rootMargin: MARGIN },
    )
    observer.observe(part.current)
    return () => observer.disconnect()
  }, [isNear])
  return [part, isNear]
}
