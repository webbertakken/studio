import { execFileSync } from 'node:child_process'
import type { Plugin } from 'vite'

/** Seven letters: that is how people and agents name a commit, and Reflex compares the words as they are. */
const LETTERS = 7

export const releaseOf = (commit: string): string => commit.trim().slice(0, LETTERS)

const builtRelease = (): string =>
  releaseOf(execFileSync('git', ['rev-parse', 'HEAD'], { encoding: 'utf8' }))

/**
 * Names the release (docs/specs/012-reports/reports.md, Its version): to the Worker as a constant, and to the page in its
 * HTML alone, so that a browser keeps every script that a deploy did not change.
 */
export const releasePlugin = (release: string = builtRelease()): Plugin => ({
  name: 'studio-release',
  configEnvironment: (name) =>
    name === 'client' ? undefined : { define: { STUDIO_RELEASE: JSON.stringify(release) } },
  transformIndexHtml: () => [
    { tag: 'meta', attrs: { name: 'studio-release', content: release }, injectTo: 'head' },
  ],
})
