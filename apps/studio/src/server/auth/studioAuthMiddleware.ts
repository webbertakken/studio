import type { Context } from 'hono'
import { createMiddleware } from 'hono/factory'
import { StudioActor } from '../../shared/agentAccess'
import { StudioAuditLog } from '../audit/studioAuditLog'
import { createStudioDatabase } from '../db/studioClient'
import { resolveStudioAccess } from './resolveStudioAccess'
import type { StudioAuthContext, StudioAuthEnv } from './types'

const BEARER_PREFIX = 'Bearer '

/** Methods that only read: an agent's request with any other method is audited. */
const READ_METHODS = new Set(['GET', 'HEAD', 'OPTIONS'])

type AuthContext = Context<{ Bindings: StudioAuthEnv; Variables: StudioAuthContext['Variables'] }>

/** Runs `work` after the response when the runtime allows, else before returning. */
async function afterResponse(c: AuthContext, work: Promise<void>): Promise<void> {
  try {
    c.executionCtx.waitUntil(work)
  } catch {
    // No execution context (tests, local tools): finish the work in band.
    await work
  }
}

/**
 * Hono middleware admitting studio operators and agents (docs/specs/015-studio/studio-access.md):
 * an operator session the main API verified, or an agent token, whose permissions (from the main
 * API) carry a studio role, an admin or a creator. Answers `401` for a missing or invalid token,
 * `403` without a studio role, and `503` when the session or the permissions cannot be read. It
 * sets the actor, and records every write by an agent that its route did not audit itself, refused
 * ones included, so the audit log always shows when an agent acted.
 */
export const studioAuthMiddleware = createMiddleware<{
  Bindings: StudioAuthEnv
  Variables: StudioAuthContext['Variables']
}>(async (c, next) => {
  const authHeader = c.req.header('Authorization')
  const token = authHeader?.startsWith(BEARER_PREFIX)
    ? authHeader.slice(BEARER_PREFIX.length)
    : undefined

  const access = await resolveStudioAccess(c.env, token, 'http')
  if (!access.ok) {
    return c.json(
      { error: access.error, ...(access.code ? { code: access.code } : {}) },
      access.status,
    )
  }

  c.set('uid', access.uid)
  c.set('email', access.email)
  c.set('displayName', access.displayName)
  c.set('permissions', access.permissions)
  c.set('actor', access.actor)

  await next()

  const { actor } = access
  if (StudioActor.isPerson(actor) || READ_METHODS.has(c.req.method) || c.get('audited')) {
    return undefined
  }
  await afterResponse(
    c,
    new StudioAuditLog(createStudioDatabase(c.env.STUDIO_DB)).record({
      actor,
      action: 'agentRequest',
      target: `${c.req.method} ${c.req.path}`,
      detail: { method: c.req.method, path: c.req.path, status: c.res.status },
    }),
  )
  return undefined
})
