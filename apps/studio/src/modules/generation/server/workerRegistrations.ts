/**
 * A computer's request to join (worker-pool.md, "Joining the pool"): written down while there is
 * room for one more, and approved or rejected exactly once.
 *
 * Each decision is one write conditional on the request still being pending, so two operators (or
 * one double click) never issue two workers, and a rejection never lands on a request that already
 * issued one. Approval writes the decision and the issued worker in one D1 batch (a transaction):
 * the worker row is copied from the request only when this approval's decision is the one stored.
 */

import { and, asc, desc, eq, getTableColumns, is, SQL, sql, type Table } from 'drizzle-orm'
import type { GraphicsDatabase } from '../../../server/db/graphicsClient'
import { studioWorkers, workerRegistrationRequests } from '../../../server/db/graphicsSchema'
import { DAY_MS } from '../../../shared/kernel'
import { nowIso } from './routes/timestamps'
import { hashToken, mintToken } from './workerAuth'

/** Why a request could not be decided: it does not exist, or it is no longer pending. */
export type RegistrationRefusal =
  | { readonly outcome: 'notFound' }
  | { readonly outcome: 'alreadyDecided'; readonly status: string }

export type RegistrationApproval =
  | { readonly outcome: 'approved'; readonly workerId: string }
  | RegistrationRefusal

/** What a computer says of itself, and where it asked from. */
export type RegistrationRequest = Pick<
  typeof workerRegistrationRequests.$inferSelect,
  | 'installId'
  | 'registrationSecretHash'
  | 'machineName'
  | 'username'
  | 'label'
  | 'agentVersion'
  | 'engine'
  | 'vramTotalGb'
  | 'vramThresholdGb'
  | 'supportedModels'
  | 'sourceIp'
  | 'sourceNetwork'
  | 'askedFrom'
  | 'userAgent'
  | 'machineId'
>

export type RegistrationRejection = { readonly outcome: 'rejected' } | RegistrationRefusal

export type RegistrationAsk =
  | { readonly outcome: 'waiting'; readonly requestId: string }
  | { readonly outcome: 'full' }

/** Computers that may wait to be let in at once, and those of one network among them. */
export const WAITING_MOST = 50
export const WAITING_MOST_OF_A_NETWORK = 5

/** The requests the owner's list shows: every one that waits, then the latest decided. */
export const LISTED_MOST = 100

/** How long a request waits, and how long a refusal is remembered; a computer still waiting then asks again. */
export const WAITING_KEPT_DAYS = 7
export const REJECTED_KEPT_DAYS = 30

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
   * Writes a request down, unless its install waits already or too many do. The count and the write are one
   * statement, so requests sent at once never pass the most.
   */
  async ask(request: RegistrationRequest): Promise<RegistrationAsk> {
    const id = `rr-${crypto.randomUUID()}`
    const { installId, sourceNetwork } = request
    const waiting = sql`SELECT COUNT(*) FROM workerRegistrationRequests WHERE status = 'pending'`
    await this.database.run(sql`
      INSERT INTO workerRegistrationRequests
        (id, installId, registrationSecretHash, machineName, username, label, agentVersion, engine, vramTotalGb,
         vramThresholdGb, supportedModels, sourceIp, sourceNetwork, askedFrom, userAgent, machineId)
      SELECT ${id}, ${installId}, ${request.registrationSecretHash}, ${request.machineName}, ${request.username},
        ${request.label}, ${request.agentVersion}, ${request.engine}, ${request.vramTotalGb},
        ${request.vramThresholdGb}, ${request.supportedModels}, ${request.sourceIp}, ${sourceNetwork},
        ${request.askedFrom}, ${request.userAgent}, ${request.machineId}
      WHERE (${waiting} AND installId = ${installId}) = 0
        AND (${waiting}) < ${WAITING_MOST}
        AND (${waiting} AND sourceNetwork = ${sourceNetwork}) < ${WAITING_MOST_OF_A_NETWORK}
    `)
    const known = await this.database
      .select({ id: requests.id })
      .from(requests)
      .where(and(eq(requests.installId, installId), eq(requests.status, 'pending')))
      .get()
    return known ? { outcome: 'waiting', requestId: known.id } : { outcome: 'full' }
  }

  /** The requests for the owner to look at, waiting ones first. */
  list() {
    return this.database
      .select()
      .from(requests)
      .orderBy(
        asc(sql`CASE ${requests.status} WHEN 'pending' THEN 0 WHEN 'rejected' THEN 1 ELSE 2 END`),
        desc(requests.requestedAt),
      )
      .limit(LISTED_MOST)
      .all()
  }

  /** Clears requests that were never let in, once they are old; answers how many. */
  async clearOld(now: Date): Promise<number> {
    const daysAgo = (days: number) => new Date(now.getTime() - days * DAY_MS).toISOString()
    const cleared = await this.database.run(sql`
      DELETE FROM workerRegistrationRequests
      WHERE (status = 'pending' AND datetime(requestedAt) < datetime(${daysAgo(WAITING_KEPT_DAYS)}))
        OR (status = 'rejected'
          AND datetime(COALESCE(decidedAt, requestedAt)) < datetime(${daysAgo(REJECTED_KEPT_DAYS)}))
    `)
    return cleared.meta.changes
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
