// How long ago something happened, in words a person reads at a glance (information-architecture.md,
// States): "just now", "4 min ago", "3 h ago", "yesterday", then the date.
import { useEffect, useState } from 'react'

/** A stored instant: ISO 8601, or SQLite's `YYYY-MM-DD HH:MM:SS` in UTC. */
export const instantOf = (stored: string): Date =>
  new Date(stored.includes('T') ? stored : `${stored.replace(' ', 'T')}Z`)

const MINUTE = 60_000
const HOUR = 60 * MINUTE
const DAY = 24 * HOUR

const dateWords = new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'short' })

export const ago = (stored: string, now: Date): string => {
  const then = instantOf(stored)
  const elapsed = now.getTime() - then.getTime()
  if (Number.isNaN(elapsed)) return 'some time ago'
  if (elapsed < MINUTE) return 'just now'
  if (elapsed < HOUR) return `${Math.floor(elapsed / MINUTE)} min ago`
  if (elapsed < DAY) return `${Math.floor(elapsed / HOUR)} h ago`
  if (elapsed < 2 * DAY) return 'yesterday'
  return dateWords.format(then)
}

/** How long something has run, to the minute: "under a minute", "3 min". */
export const lasting = (since: string, until: Date): string => {
  const minutes = Math.floor((until.getTime() - instantOf(since).getTime()) / MINUTE)
  return minutes < 1 ? 'under a minute' : `${minutes} min`
}

/** The time to read "ago" against, moving on every half minute so the words stay true. */
export const useNow = (given?: Date): Date => {
  const [now, setNow] = useState(() => new Date())
  useEffect(() => {
    if (given) return undefined
    const timer = setInterval(() => setNow(new Date()), 30_000)
    return () => clearInterval(timer)
  }, [given])
  return given ?? now
}
