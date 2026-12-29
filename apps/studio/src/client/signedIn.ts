/**
 * Who is signed in, as the studio last said. The first page waits for the answer; every later one opens on the last
 * answer, and the question goes out behind it. Nothing shows that should not: the studio refuses every read of
 * whoever may not read.
 */
import type { Me } from '../shared/team'
import { telemetry } from '../shared/telemetry'

/** How long an answer holds before the next page asks again behind itself. */
export const ASK_AGAIN_AFTER_MS = 30_000

/** How long "no one" holds: the step from a page to sign-in, never the time it takes to sign in. */
export const NO_ONE_HOLDS_MS = 1_000

type Answer = { readonly me: Me | null; readonly at: number }

const isSameMember = (one: Me | null, other: Me | null): boolean =>
  JSON.stringify(one) === JSON.stringify(other)

export type SignedIn = {
  /** The member signed in, or null: at once when the studio said so before. */
  readonly me: () => Promise<Me | null>
  /** Asks the studio now; a question under way answers for both. */
  readonly askAgain: () => Promise<Me | null>
  /** Whoever signed in or out just now is asked for anew. */
  readonly forget: () => void
  /** Calls back when a member who was signed in no longer is, or is described differently. */
  readonly onChanged: (listener: () => void) => void
}

export const createSignedIn = (
  ask: () => Promise<Me | null>,
  now: () => number = Date.now,
): SignedIn => {
  const listeners = new Set<() => void>()
  let last: Answer | undefined
  let asking: Promise<Me | null> | undefined

  const askAgain = (): Promise<Me | null> => {
    if (asking) return asking
    const question = ask()
      .then((me) => {
        // Forgotten meanwhile: this answer is about who was here before.
        if (asking !== question) return me
        const before = last?.me
        last = { me, at: now() }
        if (before && !isSameMember(before, me)) for (const listener of listeners) listener()
        return me
      })
      .finally(() => {
        if (asking === question) asking = undefined
      })
    asking = question
    return question
  }

  return {
    askAgain,
    me: async () => {
      if (!last) return askAgain()
      const { me, at } = last
      if (now() - at < (me ? ASK_AGAIN_AFTER_MS : NO_ONE_HOLDS_MS)) return me
      if (!me) return askAgain()
      askAgain().catch((error: unknown) =>
        telemetry.transient('signIn', 'who is signed in stays as last said', { error }),
      )
      return me
    },
    forget: () => {
      last = undefined
      asking = undefined
    },
    onChanged: (listener) => void listeners.add(listener),
  }
}
