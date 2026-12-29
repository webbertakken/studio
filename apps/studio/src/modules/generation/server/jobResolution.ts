/**
 * Resolved failures (generation-queue.md, "Resolved failures"): a failed job marked resolved keeps
 * when, by whom and why, and the queue's lists leave it out unless asked. Every way a job is queued
 * again clears its resolution, so its next failure shows.
 */
import { sql } from 'drizzle-orm'
import { nowIso } from './routes/timestamps'

/** A job queued anew is last in line, no longer resolved, waits for no later try, and no machine failed or lost it. */
export const QUEUED_ANEW = {
  queuedAt: nowIso(),
  resolvedAt: null,
  resolvedBy: null,
  resolution: null,
  retryAt: null,
  failedOn: null,
  losses: 0,
} as const

/** The same for an upsert's `set`, which writes SQL. */
export const QUEUED_ANEW_SQL = {
  queuedAt: nowIso(),
  resolvedAt: sql`NULL`,
  resolvedBy: sql`NULL`,
  resolution: sql`NULL`,
  retryAt: sql`NULL`,
  failedOn: sql`NULL`,
  losses: sql`0`,
} as const
