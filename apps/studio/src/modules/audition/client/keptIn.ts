import { Json } from '../../../shared/kernel'
import { telemetry } from '../../../shared/telemetry'

/** What this browser keeps under a key; one that keeps nothing (a private window) loses it with the page. */
export const keptIn = (key: string) => ({
  read: () => {
    try {
      const parsed = Json.parse(localStorage.getItem(key) ?? '[]')
      return parsed.ok ? parsed.value : []
    } catch (error) {
      telemetry.degraded('audition', 'the browser keeps nothing', { error })
      return []
    }
  },
  write: (rows: unknown) => {
    try {
      localStorage.setItem(key, JSON.stringify(rows))
    } catch (error) {
      telemetry.degraded('audition', 'the browser keeps nothing', { error })
    }
  },
})
