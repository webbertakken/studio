/**
 * Resolved failures (generation-queue.md, "Resolved failures"): a failed job marked resolved keeps
 * when, by whom and why, and the queue's lists leave it out unless asked. Every way a job is queued
 * again clears its resolution, so its next failure shows.
 */
import { sql } from 'drizzle-orm'

/** A job queued anew is no longer resolved, and waits for no later try. */
export const QUEUED_ANEW = {
  resolvedAt: null,
  resolvedBy: null,
  resolution: null,
  retryAt: null,
} as const

/** The same for an upsert's `set`, which writes SQL. */
export const QUEUED_ANEW_SQL = {
  resolvedAt: sql`NULL`,
  resolvedBy: sql`NULL`,
  resolution: sql`NULL`,
  retryAt: sql`NULL`,
} as const
