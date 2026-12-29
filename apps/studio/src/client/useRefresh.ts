// A live page reads itself again on a beat while the tab is visible, and at once when it comes back into view or the
// machine back online; a hidden tab asks nothing.
import { type AnyRouter, useRouter } from '@tanstack/react-router'
import { useEffect } from 'react'

/** How often a live page (Jobs, Machines, Home) reads again. */
export const REFRESH_INTERVAL_MS = 5000

/** Runs `run`, one function for every render, on every beat. */
export const useBeat = (
  run: (router: AnyRouter) => unknown,
  intervalMs: number = REFRESH_INTERVAL_MS,
): void => {
  const router = useRouter()
  useEffect(() => {
    const beat = () => {
      if (document.visibilityState === 'visible') void run(router)
    }
    const timer = setInterval(beat, intervalMs)
    document.addEventListener('visibilitychange', beat)
    window.addEventListener('online', beat)
    return () => {
      clearInterval(timer)
      document.removeEventListener('visibilitychange', beat)
      window.removeEventListener('online', beat)
    }
  }, [router, run, intervalMs])
}

/** The page alone: what the shell around it reads changes rarely (studioRoute.tsx). */
const readPage = (router: AnyRouter) => {
  const page = router.state.matches.at(-1)?.id
  return router.invalidate({ filter: (match) => match.id === page })
}

export const useRefresh = (intervalMs?: number): void => useBeat(readPage, intervalMs)
