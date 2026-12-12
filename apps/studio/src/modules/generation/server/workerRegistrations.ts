/**
 * Deciding a worker registration request (studio-access.md, "Worker registration"): a pending
 * request is approved or rejected exactly once.
 *
 * Each decision is one write conditional on the request still being pending, so two operators (or
 * one double click) never issue two workers, and a rejection never lands on a request that already
 * issued one. Approval writes the decision and the issued worker in one D1 batch (a transaction):
 * the worker row is copied from the request only when this approval's decision is the one stored.
 */

import { and, eq, getTableColumns, is, SQL, sql, type Table } from 'drizzle-orm'
import type { GraphicsDatabase } from '../../../server/db/graphicsClient'
import { studioWorkers, workerRegistrationRequests } from '../../../server/db/graphicsSchema'
import { nowIso } from './routes/timestamps'
import { hashToken, mintToken } from './workerAuth'

/** Why a request could not be decided: it does not exist, or it is no longer pending. */
export type RegistrationRefusal =
  | { readonly outcome: 'notFound' }
  | { readonly outcome: 'alreadyDecided'; readonly status: string }

export type RegistrationApproval =
  | { readonly outcome: 'approved'; readonly workerId: string }
  | RegistrationRefusal

export type RegistrationRejection = { readonly outcome: 'rejected' } | RegistrationRefusal

const requests = workerRegistrationRequests

/**
 * Every column of `table`, in schema order, at its schema default (null without one): the start of
 * an insert-select, which names every column, so a column added later keeps its default here too.
 */
function columnDefaults(table: Table): Record<string, SQL> {
  return Object.fromEntries(
    Object.entries(getTableColumns(table)).map(([key, column]) => {
      const fallback: unknown = column.default ?? column.defaultFn?.()
      if (fallback === undefined) return [key, sql`null`]
      return [key, is(fallback, SQL) ? fallback : sql`${fallback}`]
    }),
  )
}

export class WorkerRegistrationStore {
  private readonly database: GraphicsDatabase

  constructor(database: GraphicsDatabase) {
    this.database = database
  }

  /**
   * Approves a pending request and issues its worker, with an unguessable placeholder token hash
   * that the worker's first poll replaces with its real one.
   */
  async approve(id: string, decidedBy: string): Promise<RegistrationApproval> {
    const workerId = crypto.randomUUID()
    const placeholderHash = await hashToken(mintToken())
    const decidedAt = nowIso()
    const issuedWorker = {
      ...columnDefaults(studioWorkers),
      id: sql`${workerId}`,
      machineName: requests.machineName,
      username: requests.username,
      agentVersion: requests.agentVersion,
      engine: requests.engine,
      vramTotalGb: requests.vramTotalGb,
      vramThresholdGb: requests.vramThresholdGb,
      autoStart: sql`1`,
      autoEnabled: sql`1`,
      supportedModels: requests.supportedModels,
      authTokenHash: sql`${placeholderHash}`,
      lastHeartbeatAt: decidedAt,
    }
    const [decided] = await this.database.batch([
      this.database
        .update(requests)
        .set({
          status: 'approved',
          decidedAt,
          decidedBy,
          issuedWorkerId: workerId,
          issuedAuthTokenHash: placeholderHash,
        })
        .where(and(eq(requests.id, id), eq(requests.status, 'pending')))
        .returning({ id: requests.id }),
      // Copies the request only when the decision above stored this approval's worker id.
      this.database.insert(studioWorkers).select(
        this.database
          .select(issuedWorker)
          .from(requests)
          .where(and(eq(requests.id, id), eq(requests.issuedWorkerId, workerId)))
          .getSQL(),
      ),
    ])
    if (decided.length === 0) return this.refusal(id)
    return { outcome: 'approved', workerId }
  }

  /** Rejects a pending request; the reason, when there is one, is shown to the polling worker. */
  async reject(
    id: string,
    decidedBy: string,
    rejectionReason: string | null,
  ): Promise<RegistrationRejection> {
    const decided = await this.database
      .update(requests)
      .set({ status: 'rejected', decidedAt: nowIso(), decidedBy, rejectionReason })
      .where(and(eq(requests.id, id), eq(requests.status, 'pending')))
      .returning({ id: requests.id })
      .all()
    if (decided.length === 0) return this.refusal(id)
    return { outcome: 'rejected' }
  }

  /** Why a decision found no pending request to write. */
  private async refusal(id: string): Promise<RegistrationRefusal> {
    const found = await this.database
      .select({ status: requests.status })
      .from(requests)
      .where(eq(requests.id, id))
      .get()
    return found ? { outcome: 'alreadyDecided', status: found.status } : { outcome: 'notFound' }
  }
}
