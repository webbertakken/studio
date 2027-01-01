// The jobs of the page, which grow as it is scrolled (jobsHeld.ts says how the two reads become one list).
import { useState } from 'react'
import type { ApiResult } from '../../../client/api'
import type { GlobalJobView } from '../../../shared/types/worker'
import { JobsHeld } from './jobsHeld'

/** Reads the jobs after the first `offset`. */
export type ReadOlderJobs = (
  offset: number,
) => Promise<ApiResult<{ readonly jobs: ReadonlyArray<GlobalJobView> }>>

export const useOlderJobs = (newest: ReadonlyArray<GlobalJobView>, read: ReadOlderJobs) => {
  const [held, setHeld] = useState(() => JobsHeld.of(newest))
  const [reading, setReading] = useState(false)
  const [unread, setUnread] = useState(false)
  const shown = held.newest === newest ? held : JobsHeld.renewed(held, newest)
  if (shown !== held) setHeld(shown)

  const showMore = async () => {
    if (reading || shown.ended) return
    setReading(true)
    setUnread(false)
    const result = await read(shown.jobs.length)
    setReading(false)
    setUnread(!result.ok)
    if (result.ok) setHeld((current) => JobsHeld.grown(current, result.value.jobs))
  }

  return {
    jobs: shown.jobs,
    ended: shown.ended,
    reading,
    unread,
    showMore,
    forget: (id: string) => setHeld((current) => JobsHeld.without(current, id)),
  }
}
