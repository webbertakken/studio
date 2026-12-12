// One middleware resolves who is calling (public-api.md, Shape): a member's session cookie or an
// agent token, through the same resolver as every module; app tokens join it with the apps module.
import { createMiddleware } from 'hono/factory'
import type { Role } from '../shared/roles'
import { type Scope, sessionScopes } from '../shared/scopes'
import { resolveStudioAccess } from './auth/studioAccess'
import type { StudioEnv } from './env'
import { refuse } from './errors'

export type Caller = {
  /** A member by their session, or an agent by a token a member approved (team.md, Agents). */
  readonly kind: 'member' | 'agent'
  readonly userId: string
  readonly role: Role
  readonly scopes: ReadonlySet<Scope>
}

export type CallerContext = { Bindings: StudioEnv; Variables: { caller: Caller | null } }

export const resolveCaller = createMiddleware<CallerContext>(async (context, next) => {
  const access = await resolveStudioAccess(context.env, context.req.raw)
  context.set(
    'caller',
    access.ok
      ? {
          kind: access.actor.kind === 'agent' ? 'agent' : 'member',
          userId: access.uid,
          role: access.role,
          scopes: sessionScopes(access.role),
        }
      : null,
  )
  await next()
})

/** The caller, or a 401; then a 403 naming the scope when the caller lacks it. */
export const requireScope = (caller: Caller | null, scope: Scope): Caller => {
  if (!caller) return refuse(401, 'signed_out', 'Sign in first')
  if (!caller.scopes.has(scope)) return refuse(403, 'scope_missing', `This needs ${scope}`, scope)
  return caller
}

export const requireCaller = (caller: Caller | null): Caller =>
  caller ?? refuse(401, 'signed_out', 'Sign in first')
