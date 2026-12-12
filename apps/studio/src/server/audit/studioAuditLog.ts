/**
 * The studio audit log (docs/specs/015-studio/agent-access.md#the-studio-audit-log): one entry per
 * privileged change, with who acted and how. A lost entry never undoes or fails the change; it is
 * an incident, since the record is what is at risk.
 */

import { desc, eq, inArray } from 'drizzle-orm'
import {
  STUDIO_ACTOR_KINDS,
  STUDIO_AUDIT_ACTIONS,
  STUDIO_AUDIT_PAGE_MAX,
  type StudioActor,
  type StudioActorKind,
  type StudioAuditAction,
  type StudioAuditDetail,
  type StudioAuditEntry,
} from '../../shared/agentAccess'
import { jsonOrNull } from '../../shared/jsonText'
import { clamp, Codec, type Decoder, memberOf } from '../../shared/kernel'
import { telemetry } from '../../shared/telemetry'
import type { StudioDatabase } from '../db/studioClient'
import { studioAuditLog, type StudioAuditRow } from '../db/studioSchema'

export type StudioAuditRecord = {
  readonly actor: StudioActor
  readonly action: StudioAuditAction
  readonly target: string
  readonly detail?: StudioAuditDetail | null
}

const AUDIT_DETAIL: Decoder<StudioAuditDetail> = Codec.record(
  Codec.union(Codec.string, Codec.number, Codec.boolean, Codec.literal(null)),
)

/** A stored entry as the studio shows it; one of an actor or action this build does not know is none. */
const toEntry = (row: StudioAuditRow): StudioAuditEntry[] => {
  const detail = row.detail ? jsonOrNull(row.detail, AUDIT_DETAIL) : null
  if (row.detail && detail === null) {
    telemetry.degraded('audit', 'audit detail unreadable', { id: row.id })
  }
  const actorKind = memberOf(STUDIO_ACTOR_KINDS, row.actorKind)
  const action = memberOf(STUDIO_AUDIT_ACTIONS, row.action)
  if (actorKind === null || action === null) {
    telemetry.degraded('audit', 'audit entry of an unknown actor or action left out', {
      id: row.id,
    })
    return []
  }
  return [
    {
      id: row.id,
      at: row.at,
      actorKind,
      actorLabel: row.actorLabel,
      tokenId: row.tokenId,
      action,
      target: row.target,
      detail,
    },
  ]
}

const boundedLimit = (limit: number): number =>
  clamp(Math.trunc(limit) || STUDIO_AUDIT_PAGE_MAX, 1, STUDIO_AUDIT_PAGE_MAX)

export class StudioAuditLog {
  private readonly database: StudioDatabase
  private readonly now: () => string

  constructor(database: StudioDatabase, now: () => string = () => new Date().toISOString()) {
    this.database = database
    this.now = now
  }

  /** Records one change; never throws. */
  async record(record: StudioAuditRecord): Promise<void> {
    try {
      await this.database
        .insert(studioAuditLog)
        .values({
          at: this.now(),
          actorKind: record.actor.kind,
          actorUid: record.actor.uid,
          actorLabel: record.actor.label,
          tokenId: record.actor.tokenId,
          action: record.action,
          target: record.target,
          detail: record.detail ? JSON.stringify(record.detail) : null,
        })
        .run()
      telemetry.trace('audit', 'recorded', {
        action: record.action,
        target: record.target,
        actorKind: record.actor.kind,
      })
    } catch (error) {
      telemetry.incident('audit', 'audit entry lost', {
        action: record.action,
        target: record.target,
        actorKind: record.actor.kind,
        error,
      })
    }
  }

  /** The entries whose target is `target`, newest first. */
  async forTarget(target: string, limit = STUDIO_AUDIT_PAGE_MAX): Promise<StudioAuditEntry[]> {
    const rows = await this.database
      .select()
      .from(studioAuditLog)
      .where(eq(studioAuditLog.target, target))
      .orderBy(desc(studioAuditLog.at), desc(studioAuditLog.id))
      .limit(boundedLimit(limit))
      .all()
    return rows.flatMap(toEntry)
  }

  /** The newest entries, by any actor or by the given kinds only. */
  async latest(
    options: {
      readonly actorKinds?: ReadonlyArray<StudioActorKind> | undefined
      readonly limit?: number | undefined
    } = {},
  ): Promise<StudioAuditEntry[]> {
    const kinds = options.actorKinds
    const rows = await this.database
      .select()
      .from(studioAuditLog)
      .where(kinds ? inArray(studioAuditLog.actorKind, [...kinds]) : undefined)
      .orderBy(desc(studioAuditLog.at), desc(studioAuditLog.id))
      .limit(boundedLimit(options.limit ?? STUDIO_AUDIT_PAGE_MAX))
      .all()
    return rows.flatMap(toEntry)
  }
}
