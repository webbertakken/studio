/**
 * Tells Reflex which release of the studio runs, once for each (docs/specs/012-reports/reports.md, Its version): the
 * answer to a report waits there until the release that it names came out.
 */
import { eq } from 'drizzle-orm'
import { database } from '../../../server/db/database'
import { retryableD1 } from '../../../server/db/withD1Retry'
import type { StudioEnv } from '../../../server/env'
import { RELEASE } from '../../../shared/release'
import { telemetry } from '../../../shared/telemetry'
import { reflexOf } from './reflex'
import { toldRelease } from './schema'

export const Releases = {
  onTheClock: async (env: StudioEnv, now: Date, release: string = RELEASE): Promise<void> => {
    const reflex = reflexOf(env)
    if (!reflex) return
    const db = database(retryableD1(env.STUDIO_DB))
    const told = await db.select().from(toldRelease).where(eq(toldRelease.release, release)).get()
    if (told || !(await reflex.tellRelease(release))) return
    await db.insert(toldRelease).values({ release, toldAt: now }).onConflictDoNothing()
    telemetry.trace('reports', 'Reflex knows this release', { release })
  },
} as const
