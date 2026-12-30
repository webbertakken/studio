import { eq } from 'drizzle-orm'
import type { PlayerUid } from '../../shared/kernel'
import { database } from '../db/database'
import type { StudioEnv } from '../env'
import { user } from './schema'

/**
 * Whether the studio's owner is behind a call, in person or by an agent: an agent holds a member's role whoever it acts
 * for, so its person is asked for.
 */
export const isOwnerBehind = async (
  env: Pick<StudioEnv, 'STUDIO_DB'>,
  uid: PlayerUid,
): Promise<boolean> => {
  const row = await database(env.STUDIO_DB)
    .select({ role: user.role })
    .from(user)
    .where(eq(user.id, uid))
    .get()
  return row?.role === 'owner'
}
