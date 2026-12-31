/**
 * Reports on their way from this device (docs/specs/012-reports/reports.md, On its way). One is put down here first and
 * leaves once the studio has it, so a report that was sent without a connection goes out by itself later on, after the page
 * was closed as well.
 */
import type { ApiResult } from '../../../client/api'
import { isObjectLike } from '../../../shared/kernel'
import type { ReportSent } from '../../../shared/reports/reportsApi'
import { telemetry } from '../../../shared/telemetry'

export type Waiting = {
  readonly id: string
  /** Whose it is, for a device where several people sign in; null when nobody could say. */
  readonly userId: string | null
  readonly report: ReportSent
}

/** Where they are kept on the device. */
export type OutboxStore = {
  readonly all: () => Promise<readonly Waiting[]>
  readonly put: (one: Waiting) => Promise<void>
  readonly remove: (id: string) => Promise<void>
}

const NAME = 'studio-reports'
const STORE = 'waiting'

const done = <Value>(request: IDBRequest<Value>): Promise<Value> =>
  new Promise((resolve, reject) => {
    request.addEventListener('success', () => resolve(request.result))
    request.addEventListener('error', () => reject(request.error ?? new Error('not kept')))
  })

const open = async (): Promise<IDBDatabase> => {
  const request = indexedDB.open(NAME, 1)
  request.addEventListener('upgradeneeded', () =>
    request.result.createObjectStore(STORE, { keyPath: 'id' }),
  )
  return done(request)
}

const within = async <Value>(
  mode: IDBTransactionMode,
  ask: (store: IDBObjectStore) => IDBRequest<Value>,
): Promise<Value> => {
  const opened = await open()
  try {
    return await done(ask(opened.transaction(STORE, mode).objectStore(STORE)))
  } finally {
    opened.close()
  }
}

const isWaiting = (row: unknown): row is Waiting =>
  isObjectLike(row) && 'id' in row && 'userId' in row && 'report' in row

/** The browser's own database: a picture is too large for its smaller stores. */
export const deviceStore: OutboxStore = {
  all: async () => {
    const rows: readonly unknown[] = await within('readonly', (store) => store.getAll())
    return rows.filter(isWaiting)
  },
  put: async (one) => {
    await within('readwrite', (store) => store.put(one))
  },
  remove: async (id) => {
    await within('readwrite', (store) => store.delete(id))
  },
}

export type SendOutcome =
  | { readonly is: 'sent' }
  /** It waits on this device; `isKept` is false when it goes with the page. */
  | { readonly is: 'waiting'; readonly isKept: boolean }
  | { readonly is: 'refused'; readonly why: string }

/** Whether the same report can go through later: the studio is away or full, or nobody is signed in just now. */
const mayPass = (status: number): boolean =>
  status === 0 || status === 401 || status === 408 || status === 429 || status >= 500

type Came =
  | { readonly is: 'sent' }
  | { readonly is: 'waiting' }
  | { readonly is: 'refused'; readonly why: string }

type Send = (report: ReportSent) => Promise<ApiResult<unknown>>

export const createOutbox = (send: Send, store: OutboxStore = deviceStore) => {
  /** Those of this page, for a browser that keeps nothing. */
  const held = new Map<string, Waiting>()
  const listeners = new Set<() => void>()
  let many = 0
  let flushing: Promise<void> | undefined

  const all = async (): Promise<readonly Waiting[]> => {
    const kept = await store.all().catch((error: unknown) => {
      telemetry.transient('reports', 'this device tells of no reports that wait', { error })
      return []
    })
    const there = new Set(kept.map(({ id }) => id))
    return [...kept, ...[...held.values()].filter(({ id }) => !there.has(id))]
  }
  const count = async (): Promise<void> => {
    many = (await all()).length
    for (const listener of listeners) listener()
  }
  const put = async (one: Waiting): Promise<boolean> => {
    held.set(one.id, one)
    try {
      await store.put(one)
      return true
    } catch (error) {
      telemetry.degraded('reports', 'this device keeps no report', { error })
      return false
    }
  }
  const remove = async (id: string): Promise<void> => {
    held.delete(id)
    await store
      .remove(id)
      .catch((error: unknown) =>
        telemetry.transient('reports', 'a report that was sent stays on this device', { error }),
      )
  }

  /** Sends one that is put down already; one that can never go through leaves with its reason. */
  const attempt = async ({ id, report }: Waiting): Promise<Came> => {
    const answer = await send(report)
    if (!answer.ok && mayPass(answer.status)) return { is: 'waiting' }
    await remove(id)
    return answer.ok ? { is: 'sent' } : { is: 'refused', why: answer.error.error }
  }

  return {
    send: async (report: ReportSent, userId: string | null): Promise<SendOutcome> => {
      const one = { id: report.id, userId, report }
      const isKept = await put(one)
      const came = await attempt(one)
      await count()
      return came.is === 'waiting' ? { is: 'waiting', isKept } : came
    },

    /** Tries all that wait here for whoever is signed in; one run at a time. */
    flush: (userId: string | null): Promise<void> => {
      flushing ??= (async () => {
        for (const one of await all()) {
          if (one.userId !== null && one.userId !== userId) continue
          const came = await attempt(one)
          if (came.is === 'waiting') break
          if (came.is === 'refused')
            telemetry.incident('reports', 'a report that waited was refused', { why: came.why })
        }
        await count()
      })().finally(() => {
        flushing = undefined
      })
      return flushing
    },

    /** How many wait on this device. */
    waiting: () => many,
    subscribe: (listener: () => void) => {
      listeners.add(listener)
      return () => void listeners.delete(listener)
    },
  }
}

export type Outbox = ReturnType<typeof createOutbox>
