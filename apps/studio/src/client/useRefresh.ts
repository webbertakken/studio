// A live page reads its route again on a beat while the tab is visible, and at once when it comes
// back into view; a hidden tab asks nothing.
import { useRouter } from '@tanstack/react-router'
import { useEffect } from 'react'

/** How often a live page (Jobs, Machines, Home) reads again. */
export const REFRESH_INTERVAL_MS = 5000

export const useRefresh = (intervalMs: number = REFRESH_INTERVAL_MS): void => {
  const router = useRouter()
  useEffect(() => {
    const refresh = () => {
      if (document.visibilityState === 'visible') void router.invalidate()
    }
    const timer = setInterval(refresh, intervalMs)
    document.addEventListener('visibilitychange', refresh)
    return () => {
      clearInterval(timer)
      document.removeEventListener('visibilitychange', refresh)
    }
  }, [router, intervalMs])
}
