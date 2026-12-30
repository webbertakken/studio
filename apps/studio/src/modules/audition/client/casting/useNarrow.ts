import { useSyncExternalStore } from 'react'

const NARROW = '(max-width: 760px)'

const listen = (told: () => void) => {
  const query = matchMedia(NARROW)
  query.addEventListener('change', told)
  return () => query.removeEventListener('change', told)
}

/** Whether the page stands on a phone, where the wish belongs to the bar under the thumb. */
export const useNarrow = (): boolean =>
  useSyncExternalStore(
    typeof matchMedia === 'undefined' ? () => () => undefined : listen,
    () => typeof matchMedia !== 'undefined' && matchMedia(NARROW).matches,
  )
