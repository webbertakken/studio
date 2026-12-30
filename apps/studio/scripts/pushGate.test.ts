// Rules: README.md (Work on it): what a push is checked for before it leaves.
import { describe, expect, it } from 'vitest'
import { checksFor } from './pushGate.ts'

const NEW = 'a'.repeat(40)
const MERGED = 'b'.repeat(40)
const FORK = 'c'.repeat(40)
const NOTHING = '0'.repeat(40)

/** Where a commit left the main branch, as git tells: a merged one lies on it, an unknown one has no such place. */
const leftMainAt = (commit: string): string | null =>
  ({ [NEW]: FORK, [MERGED]: MERGED })[commit] ?? null

const branch = (name: string, commit: string, remote = NOTHING) =>
  `refs/heads/${name} ${commit} refs/heads/${name} ${remote}\n`
const deletion = (name: string) => `(delete) ${NOTHING} refs/heads/${name} ${MERGED}\n`

describe('what a push is checked for', () => {
  it('is what it changes since it left the main branch', () => {
    expect(checksFor(branch('fix/one', NEW), leftMainAt)).toEqual({ tests: 'changed', since: FORK })
  })

  it('is nothing when it only deletes branches', () => {
    expect(checksFor(deletion('fix/one') + deletion('fix/two'), leftMainAt)).toEqual({
      tests: 'none',
    })
  })

  it('is nothing when every commit is on the main branch already', () => {
    expect(checksFor(branch('fix/one', MERGED), leftMainAt)).toEqual({ tests: 'none' })
  })

  it('is nothing when git has nothing to push', () => {
    expect(checksFor('', leftMainAt)).toEqual({ tests: 'none' })
  })

  it('is the new branch when an old one goes with it', () => {
    const both = deletion('fix/old') + branch('fix/one', NEW)
    expect(checksFor(both, leftMainAt)).toEqual({ tests: 'changed', since: FORK })
  })

  it('is everything when git does not know where it left the main branch', () => {
    expect(checksFor(branch('fix/one', 'd'.repeat(40)), leftMainAt)).toEqual({ tests: 'all' })
  })

  it('is everything when two branches left the main branch at different places', () => {
    const elsewhere = 'e'.repeat(40)
    const places = (commit: string) => (commit === NEW ? FORK : elsewhere)
    const both = branch('fix/one', NEW) + branch('fix/two', 'd'.repeat(40))
    expect(checksFor(both, places)).toEqual({ tests: 'all' })
  })
})
