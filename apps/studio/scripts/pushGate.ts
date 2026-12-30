/**
 * What a push is checked for before it leaves (README.md, Work on it). CI runs every check on the pull request and
 * holds back its merge, so here a push proves its own changes and no more.
 */

/** The tests to run: none, those that reach a file changed since a commit, or all of them. */
export type PushChecks =
  | { readonly tests: 'none' }
  | { readonly tests: 'changed'; readonly since: string }
  | { readonly tests: 'all' }

const NO_COMMIT = /^0+$/

/** The commits a push brings, from the lines git hands its hook: local ref, local commit, remote ref, remote commit. */
const commitsOf = (pushed: string): string[] =>
  pushed.split('\n').flatMap((line) => {
    const commit = line.split(' ')[1]
    return commit === undefined || NO_COMMIT.test(commit) ? [] : [commit]
  })

/**
 * The checks for what git says is pushed. `leftMainAt` answers where a commit left the main branch: the commit itself
 * when it lies on it, null when git cannot tell.
 */
export const checksFor = (
  pushed: string,
  leftMainAt: (commit: string) => string | null,
): PushChecks => {
  const fresh = commitsOf(pushed)
    .map((commit) => ({ commit, since: leftMainAt(commit) }))
    .filter(({ commit, since }) => commit !== since)
  const [first] = fresh
  if (!first) return { tests: 'none' }
  const { since } = first
  if (since === null || fresh.some((one) => one.since !== since)) return { tests: 'all' }
  return { tests: 'changed', since }
}
