import type { Context } from 'hono'
import { StudioActor } from '../../shared/agentAccess'
import type { StudioAuthContext } from './types'

/**
 * `GET /auth/check`: the AuthGate probe; reports who the caller is, what they may author, and
 * whether they are the owner in person (who alone may withdraw without a reason).
 */
export const authCheck = <E extends StudioAuthContext>(c: Context<E>) =>
  c.json({
    ok: true,
    uid: c.get('uid'),
    role: c.get('role'),
    ownerInPerson: c.get('role') === 'owner' && StudioActor.isPerson(c.get('actor')),
  })
