import type { Database } from '../../../../server/db/database'
import type { StudioEnv } from '../../../../server/env'
import type { WordsDependencies } from '../../../brainstorm/server/askWords'
import { wordsDependenciesOf } from '../../../brainstorm/server/askWords'
import { auditionDatabase } from '../games'

/** What a casting needs of the studio around it. */
export type CastingWorld = {
  readonly env: StudioEnv
  readonly db: Database
  readonly now: Date
  readonly words: WordsDependencies
}

export const castingWorldOf = (env: StudioEnv, now = new Date()): CastingWorld => ({
  env,
  db: auditionDatabase(env.STUDIO_DB),
  now,
  words: wordsDependenciesOf(env),
})

/** From then on a job that is still in line waits for a machine, and not only for its turn. */
const LONG_MS = 60_000

export const waitsLong = (
  { status, queuedAt }: { readonly status: string; readonly queuedAt: string | null },
  now: Date,
): boolean =>
  status === 'queued' && queuedAt !== null && now.getTime() - Date.parse(queuedAt) > LONG_MS
