/**
 * A page keeps what it shows when reading it again fails (information-architecture.md, When the studio cannot be
 * reached): its route's read answers what it answered last, and the route counts as behind until a read succeeds.
 */
import { type AnyRoute, isNotFound, isRedirect, redirect } from '@tanstack/react-router'
import { telemetry } from '../shared/telemetry'

/** What a steady read uses of a route loader's arguments. */
export type ReadArguments = {
  readonly route: { readonly id: string }
  readonly params: unknown
  readonly deps: unknown
  readonly context: { readonly me?: { readonly id: string } | null }
  readonly preload: boolean
  readonly abortController: AbortController
}

type SteadyOptions<Data> = {
  /** What is read, apart from for whom; the route's parameters and dependencies unless told. */
  readonly of?: (from: ReadArguments) => unknown
  /** What it answers when it fails before it ever succeeded; without it, it fails. */
  readonly otherwise?: Data
}

const isRead = (loader: unknown): loader is (from: ReadArguments) => unknown =>
  typeof loader === 'function'

const paramsAndDeps = ({ params, deps }: ReadArguments) => [params, deps]

export const createSteadyReads = (askWhoIsSignedIn: () => Promise<unknown>) => {
  const listeners = new Set<() => void>()
  let behind: ReadonlySet<string> = new Set()

  const mark = (route: string, isBehind: boolean) => {
    if (behind.has(route) === isBehind) return
    behind = new Set(isBehind ? [...behind, route] : [...behind].filter((each) => each !== route))
    for (const listener of listeners) listener()
  }

  /** Whether the studio says that no one is signed in; it may be out of reach. */
  const isSignedOut = () =>
    askWhoIsSignedIn().then(
      (me) => me === null,
      () => false,
    )

  /** A route's read that answers its last data when the same cannot be read again. */
  const steady = <From extends ReadArguments, Data>(
    read: (from: From) => Data | Promise<Data>,
    { of = paramsAndDeps, otherwise }: SteadyOptions<Data> = {},
  ) => {
    let last: { readonly key: string; readonly data: Data } | undefined
    return async (from: From): Promise<Data> => {
      const key = JSON.stringify([from.context.me?.id, of(from)])
      try {
        const data = await read(from)
        last = { key, data }
        mark(from.route.id, false)
        return data
      } catch (error) {
        const isNobodyWaiting = from.preload || from.abortController.signal.aborted
        if (isNobodyWaiting || isRedirect(error) || isNotFound(error)) throw error
        if (await isSignedOut()) throw redirect({ to: '/sign-in' })
        const kept = last?.key === key ? last.data : otherwise
        if (kept === undefined) throw error
        telemetry.degraded('client', 'a page could not be read again; it shows its last read', {
          route: from.route.id,
          error,
        })
        mark(from.route.id, true)
        return kept
      }
    }
  }

  return {
    steady,
    /** Makes the read of each of `pages` steady; a page that reads nothing stays as it is. */
    keepSteady: (pages: Iterable<AnyRoute>) => {
      for (const { options } of pages) {
        const read: unknown = options.loader
        if (isRead(read)) options.loader = steady(read)
      }
    },
    /** The ids of the routes that show an earlier read; a new set on every change. */
    behind: () => behind,
    subscribe: (listener: () => void) => {
      listeners.add(listener)
      return () => void listeners.delete(listener)
    },
  }
}
