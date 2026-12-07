// One middleware resolves who is calling (public-api.md, Shape). Today a member's session cookie;
// agent and app tokens join it with their modules.
import { createMiddleware } from 'hono/factory'
import type { Role } from '../shared/roles'
import { type Scope, sessionScopes } from '../shared/scopes'
import { telemetry } from '../shared/telemetry'
import { AuthNotConfigured, authServer } from './auth/authServer'
import type { StudioEnv } from './env'
import { refuse } from './errors'

export type Caller = {
  readonly kind: 'member'
  readonly userId: string
  readonly role: Role
  readonly scopes: ReadonlySet<Scope>
}

export type CallerContext = { Bindings: StudioEnv; Variables: { caller: Caller | null } }

let reportedNotConfigured = false

export const resolveCaller = createMiddleware<CallerContext>(async (context, next) => {
  try {
    const found = await authServer(context.env).api.getSession({ headers: context.req.raw.headers })
    const role = found?.user.role
    // A removed member's session is gone already; a role-less user is never a caller.
    context.set(
      'caller',
      found && (role === 'owner' || role === 'member')
        ? { kind: 'member', userId: found.user.id, role, scopes: sessionScopes(role) }
        : null,
    )
  } catch (error) {
    if (!(error instanceof AuthNotConfigured)) throw error
    if (!reportedNotConfigured) {
      reportedNotConfigured = true
      telemetry.incident('auth', 'auth is not configured; every signed-in route answers 503', {
        error,
      })
    }
    refuse(503, 'not_configured', 'Sign-in is not configured on this studio')
  }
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
