// Rules: information-architecture.md (Jobs): the list grows as it is scrolled, and no job is shown twice or skipped.
import { describe, expect, it } from 'vitest'
import type { GlobalJobView } from '../../../shared/types/worker'
import { JOBS_PER_READ, JobsHeld } from './jobsHeld'

/** A job that last changed at minute `at`. */
const job = (id: string, at: number) =>
  ({ id, updatedAt: new Date(at * 60_000).toISOString() }) as GlobalJobView

/** Jobs `from` to `from - count + 1`, the newest first; each is named after the minute it changed. */
const run = (from: number, count: number) =>
  Array.from({ length: count }, (_, index) => job(`j${from - index}`, from - index))

const ids = ({ jobs }: JobsHeld) => jobs.map(({ id }) => id)
const named = (from: number, count: number) => run(from, count).map(({ id }) => id)

const first = run(1000, JOBS_PER_READ)
const grown = JobsHeld.grown(JobsHeld.of(first), run(900, JOBS_PER_READ))

describe('JobsHeld', () => {
  it('puts older jobs after the ones it holds, until a read comes back short', () => {
    expect(ids(grown)).toEqual(named(1000, 200))
    expect(grown.ended).toBe(false)
    expect(JobsHeld.grown(grown, run(800, 3)).ended).toBe(true)
    expect(JobsHeld.of(run(5, 5)).ended).toBe(true)
  })

  it('shows no job twice when newer ones moved the older along before they were read', () => {
    const moved = JobsHeld.grown(JobsHeld.of(first), run(902, JOBS_PER_READ))
    expect(ids(moved)).toEqual(named(1000, 198))
  })

  it('keeps the jobs that newer ones pushed out of the newest hundred', () => {
    const renewed = JobsHeld.renewed(grown, [job('new', 1001), ...first.slice(0, -1)])
    expect(ids(renewed)).toEqual(['new', ...named(1000, 200)])
  })

  it('moves an older job to the front once something happened to it', () => {
    const renewed = JobsHeld.renewed(grown, [job('j850', 1001), ...first.slice(0, -1)])
    expect(ids(renewed)).toEqual(['j850', ...named(1000, 200).filter((id) => id !== 'j850')])
  })

  it('lets go of a job that left the newest hundred for no newer one', () => {
    const renewed = JobsHeld.renewed(grown, [
      ...first.filter(({ id }) => id !== 'j990'),
      job('j900', 900),
    ])
    expect(ids(renewed)).toEqual(named(1000, 200).filter((id) => id !== 'j990'))
  })

  it('starts anew when a whole hundred changed, as jobs may lie between', () => {
    expect(ids(JobsHeld.renewed(grown, run(5000, JOBS_PER_READ)))).toEqual(
      named(5000, JOBS_PER_READ),
    )
  })

  it('holds the newest alone while nothing older was read, or when they are all there are', () => {
    const next = [job('new', 1001), ...first.slice(0, -1)]
    expect(JobsHeld.renewed(JobsHeld.of(first), next)).toEqual(JobsHeld.of(next))
    expect(JobsHeld.renewed(grown, run(3, 3))).toEqual(JobsHeld.of(run(3, 3)))
  })

  it('takes out an older job that was run again, and leaves the newest to their next read', () => {
    expect(ids(JobsHeld.without(grown, 'j850'))).not.toContain('j850')
    expect(ids(JobsHeld.without(grown, 'j1000'))).toContain('j1000')
  })
})
