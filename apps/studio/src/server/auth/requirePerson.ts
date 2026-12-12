/**
 * The person-only guard (docs/specs/015-studio/agent-access.md#what-an-agent-token-may-not-do):
 * approving sign-ins, listing or revoking others' agent tokens, and marking sets seen stay with a
 * person signed in to the studio; an agent is refused with `personOnly`.
 */

import type { Context } from 'hono'
import { createMiddleware } from 'hono/factory'
import { PERSON_ONLY_REFUSAL, StudioActor } from '../../shared/agentAccess'
import { telemetry } from '../../shared/telemetry'
import type { StudioAuthContext } from './types'

type ActorVariables = { Variables: Pick<StudioAuthContext['Variables'], 'actor'> }

/** The refusal, logged with who was refused. */
export const refusePersonOnly = <E extends ActorVariables>(c: Context<E>) => {
  telemetry.trace('agentAccess', 'person-only route refused', {
    actorKind: c.get('actor').kind,
    path: c.req.path,
  })
  return c.json(PERSON_ONLY_REFUSAL, 403)
}

export const requirePerson = createMiddleware<ActorVariables>(async (c, next) => {
  if (!StudioActor.isPerson(c.get('actor'))) return refusePersonOnly(c)
  await next()
  return undefined
})
