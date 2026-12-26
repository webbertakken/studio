/**
 * Storage of hosted calls and provider caps (docs/specs/015-studio/hosted-models.md,
 * migration 0047). The reserve is one conditional insert, so a cap holds however many calls race
 * for it, and it is idempotent: a retried insert finds its own row.
 */

import type {
  HostedCall,
  HostedCallStatus,
  HostedFailure,
  HostedRefusal,
} from '../../../shared/hosted/calls'
import { EUR_PER_USD, type HostedProvider } from '../../../shared/hosted/providers'
import { storedStrings } from '../../../shared/storedJson'

/** The part of D1 the repository uses; `D1Database` (and the retrying wrapper) satisfy it. */
export type HostedDatabase = Pick<D1Database, 'prepare'>

export type NewHostedCall = Pick<
  HostedCall,
  | 'id'
  | 'provider'
  | 'modelId'
  | 'endpoint'
  | 'mode'
  | 'gameId'
  | 'requestedBy'
  | 'assetName'
  | 'estimateMicroUsd'
  | 'month'
  | 'createdAt'
> & { readonly maker: string }

export type HostedProviderCap = {
  readonly provider: HostedProvider
  readonly capCents: number
  readonly updatedBy: string | null
  readonly updatedAt: string
}

export type HostedSpend = {
  readonly calls: number
  readonly refused: number
  readonly failed: number
  readonly spentMicroUsd: number
}

export type HostedSettlement = {
  readonly status: Extract<HostedCallStatus, 'succeeded' | 'failed'>
  readonly reason: HostedFailure | null
  readonly error: string | null
  readonly costMicroUsd: number
  readonly resultKey: string | null
  readonly at: string
}

type CallRow = {
  id: string
  provider: HostedProvider
  modelId: string
  endpoint: string
  mode: HostedCall['mode']
  gameId: string
  requestedBy: string
  maker: string | null
  assetName: string
  status: HostedCallStatus
  reason: HostedCall['reason']
  error: string | null
  estimateMicroUsd: number
  costMicroUsd: number | null
  month: string
  taskId: string | null
  pollingUrl: string | null
  uploadsJson: string | null
  resultKey: string | null
  createdAt: string
  polledAt: string | null
  settledAt: string | null
}

const toCall = ({ uploadsJson, ...row }: CallRow): HostedCall => ({
  ...row,
  uploads: storedStrings(uploadsJson),
})

/** A provider's spend in a month: settled costs, else reserved estimates; refusals count nothing. */
const SPEND_SQL = `COALESCE(SUM(CASE WHEN status = 'refused' THEN 0
  WHEN costMicroUsd IS NULL THEN estimateMicroUsd ELSE costMicroUsd END), 0)`

const INSERT_COLUMNS =
  'id, provider, modelId, endpoint, mode, gameId, requestedBy, assetName, status, reason, error, estimateMicroUsd, costMicroUsd, month, createdAt, maker'

export class HostedRepository {
  private readonly database: HostedDatabase

  constructor(database: HostedDatabase) {
    this.database = database
  }

  /**
   * Reserve a call's estimate under its provider's cap: inserts it `submitted` only when the
   * month's spend plus the estimate fits. True when the call holds the reservation.
   */
  async reserve(call: NewHostedCall): Promise<boolean> {
    await this.database
      .prepare(
        `INSERT OR IGNORE INTO studioHostedCalls (${INSERT_COLUMNS})
         SELECT ?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, 'submitted', NULL, NULL, ?9, NULL, ?10, ?11, ?12
         WHERE ((SELECT ${SPEND_SQL} FROM studioHostedCalls WHERE provider = ?2 AND month = ?10) + ?9)
           * ${EUR_PER_USD} <= (SELECT capCents FROM studioHostedProviders WHERE provider = ?2) * 10000`,
      )
      .bind(
        call.id,
        call.provider,
        call.modelId,
        call.endpoint,
        call.mode,
        call.gameId,
        call.requestedBy,
        call.assetName,
        call.estimateMicroUsd,
        call.month,
        call.createdAt,
        call.maker,
      )
      .run()
    const stored = await this.get(call.id)
    return stored?.status === 'submitted' && stored.createdAt === call.createdAt
  }

  /** Record a call that was never sent; it costs nothing. */
  async refuse(call: NewHostedCall, reason: HostedRefusal, error: string): Promise<HostedCall> {
    await this.database
      .prepare(
        `INSERT OR IGNORE INTO studioHostedCalls (${INSERT_COLUMNS}, settledAt)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'refused', ?, ?, ?, 0, ?, ?, ?, ?)`,
      )
      .bind(
        call.id,
        call.provider,
        call.modelId,
        call.endpoint,
        call.mode,
        call.gameId,
        call.requestedBy,
        call.assetName,
        reason,
        error,
        call.estimateMicroUsd,
        call.month,
        call.createdAt,
        call.maker,
        call.createdAt,
      )
      .run()
    const stored = await this.get(call.id)
    if (!stored) throw new Error(`hosted call ${call.id} was not stored`)
    return stored
  }

  /** The provider took the call: its task, where to poll it, its uploads and its quoted cost. */
  async accept(
    id: string,
    accepted: {
      readonly taskId: string
      readonly pollingUrl: string
      readonly uploads: ReadonlyArray<string>
      readonly quotedMicroUsd: number | null
    },
  ): Promise<void> {
    await this.database
      .prepare(
        `UPDATE studioHostedCalls SET taskId = ?, pollingUrl = ?, uploadsJson = ?,
           estimateMicroUsd = COALESCE(?, estimateMicroUsd)
         WHERE id = ? AND status = 'submitted'`,
      )
      .bind(
        accepted.taskId,
        accepted.pollingUrl,
        JSON.stringify(accepted.uploads),
        accepted.quotedMicroUsd,
        id,
      )
      .run()
  }

  async stampPolled(id: string, at: string): Promise<void> {
    await this.database
      .prepare(`UPDATE studioHostedCalls SET polledAt = ? WHERE id = ? AND status = 'submitted'`)
      .bind(at, id)
      .run()
  }

  /** End a submitted call; a call that already ended is left as it is. */
  async settle(id: string, settlement: HostedSettlement): Promise<HostedCall | null> {
    await this.database
      .prepare(
        `UPDATE studioHostedCalls SET status = ?, reason = ?, error = ?, costMicroUsd = ?,
           resultKey = ?, settledAt = ?
         WHERE id = ? AND status = 'submitted'`,
      )
      .bind(
        settlement.status,
        settlement.reason,
        settlement.error,
        settlement.costMicroUsd,
        settlement.resultKey,
        settlement.at,
        id,
      )
      .run()
    return this.get(id)
  }

  async get(id: string): Promise<HostedCall | null> {
    const row = await this.database
      .prepare('SELECT * FROM studioHostedCalls WHERE id = ?')
      .bind(id)
      .first<CallRow>()
    return row ? toCall(row) : null
  }

  /** Calls still submitted, oldest first. */
  async listInFlight(limit: number): Promise<HostedCall[]> {
    const { results } = await this.database
      .prepare(
        `SELECT * FROM studioHostedCalls WHERE status = 'submitted' ORDER BY createdAt, id LIMIT ?`,
      )
      .bind(limit)
      .all<CallRow>()
    return results.map(toCall)
  }

  /** A provider's newest calls. */
  async recent(provider: HostedProvider, limit: number): Promise<HostedCall[]> {
    const { results } = await this.database
      .prepare(
        `SELECT * FROM studioHostedCalls WHERE provider = ? ORDER BY createdAt DESC, id DESC LIMIT ?`,
      )
      .bind(provider, limit)
      .all<CallRow>()
    return results.map(toCall)
  }

  async spend(provider: HostedProvider, month: string): Promise<HostedSpend> {
    const row = await this.database
      .prepare(
        `SELECT COUNT(*) AS calls,
           COALESCE(SUM(CASE WHEN status = 'refused' THEN 1 ELSE 0 END), 0) AS refused,
           COALESCE(SUM(CASE WHEN status = 'failed' THEN 1 ELSE 0 END), 0) AS failed,
           ${SPEND_SQL} AS spentMicroUsd
         FROM studioHostedCalls WHERE provider = ? AND month = ?`,
      )
      .bind(provider, month)
      .first<HostedSpend>()
    return row ?? { calls: 0, refused: 0, failed: 0, spentMicroUsd: 0 }
  }

  async caps(): Promise<HostedProviderCap[]> {
    const { results } = await this.database
      .prepare(
        'SELECT provider, capCents, updatedBy, updatedAt FROM studioHostedProviders ORDER BY provider',
      )
      .all<HostedProviderCap>()
    return results
  }

  async cap(provider: HostedProvider): Promise<HostedProviderCap | null> {
    return this.database
      .prepare(
        'SELECT provider, capCents, updatedBy, updatedAt FROM studioHostedProviders WHERE provider = ?',
      )
      .bind(provider)
      .first<HostedProviderCap>()
  }

  async setCap(provider: HostedProvider, capCents: number, by: string, at: string): Promise<void> {
    await this.database
      .prepare(
        `UPDATE studioHostedProviders SET capCents = ?, updatedBy = ?, updatedAt = ? WHERE provider = ?`,
      )
      .bind(capCents, by, at, provider)
      .run()
  }
}
