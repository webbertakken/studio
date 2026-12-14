/**
 * Resolved failures (generation-queue.md, "Resolved failures"): a failed job marked resolved keeps
 * when, by whom and why, and the queue's lists leave it out unless asked. Every way a job is queued
 * again clears its resolution, so its next failure shows.
 */
import { sql } from 'drizzle-orm'

/** A job queued again is no longer resolved. */
export const UNRESOLVED = { resolvedAt: null, resolvedBy: null, resolution: null } as const

/** The same for an upsert's `set`, which writes SQL. */
export const UNRESOLVED_SQL = {
  resolvedAt: sql`NULL`,
  resolvedBy: sql`NULL`,
  resolution: sql`NULL`,
} as const
