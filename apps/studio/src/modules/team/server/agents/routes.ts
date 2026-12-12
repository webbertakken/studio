/**
 * The authenticated agent access routes (docs/specs/015-studio/agent-access.md#the-studio-cli):
 * the caller, sign-in requests to approve or deny, agent tokens to list or revoke, and the audit log.
 * Approving, denying and listing stay with people.
 */

import { Hono, type Context } from 'hono'
import {
  agentLoginStatus,
  agentLoginView,
  agentTokenView,
} from '../../../../server/auth/agentTokens'
import { refusePersonOnly, requirePerson } from '../../../../server/auth/requirePerson'
import {
  STUDIO_AUDIT_PAGE_MAX,
  uidHash,
  UserCode,
  type AccessMe,
} from '../../../../shared/agentAccess'
import { parseWholeNumber, telemetry } from '../../../../shared/kernel'
import { Permission } from '../../../../shared/kernel'
import type { AccessApp } from './types'

/** The sign-in request a route's `:userCode` names, or the answer when there is none. */
const loginByCode = async (c: Context<AccessApp>) => {
  const userCode = UserCode.normalise(c.req.param('userCode') ?? '')
  const login = userCode ? await c.get('logins').byCode(userCode) : null
  if (!login) return { response: c.json({ error: 'No sign-in request with that code' }, 404) }
  return { login }
}

const decide = (decision: 'approved' | 'denied') => async (c: Context<AccessApp>) => {
  const found = await loginByCode(c)
  if (!found.login) return found.response
  const { login } = found
  const status = agentLoginStatus(login, Date.now())
  if (status !== 'pending') {
    return c.json({ error: `This sign-in request is ${status}`, status }, 409)
  }
  const actor = c.get('actor')
  if (!(await c.get('logins').decide(login.id, actor.uid, decision))) {
    return c.json({ error: 'This sign-in request was decided already', status: 'decided' }, 409)
  }
  await c.get('auditLog').record({
    actor,
    action: decision === 'approved' ? 'agentLoginApproved' : 'agentLoginDenied',
    target: `agentLogin:${login.userCode}`,
    detail: { label: login.label },
  })
  telemetry.trace('agentAccess', decision === 'approved' ? 'sign-in approved' : 'sign-in denied', {
    loginId: login.id,
  })
  const decided = await c.get('logins').byCode(login.userCode)
  return c.json({ login: agentLoginView(decided ?? login, Date.now()) })
}

export const accessRoutes = new Hono<AccessApp>()
  .get('/me', async (c) => {
    const actor = c.get('actor')
    const row = actor.tokenId ? await c.get('tokens').get(actor.tokenId) : null
    const me: AccessMe = {
      actor,
      permissions: c.get('permissions'),
      token: row ? await agentTokenView(row) : null,
    }
    return c.json(me)
  })

  .get('/logins', requirePerson, async (c) => {
    const now = Date.now()
    const logins = await c.get('logins').pending()
    return c.json({ logins: logins.map((login) => agentLoginView(login, now)) })
  })

  .get('/logins/by-code/:userCode', requirePerson, async (c) => {
    const found = await loginByCode(c)
    if (!found.login) return found.response
    return c.json({ login: agentLoginView(found.login, Date.now()) })
  })

  .post('/logins/by-code/:userCode/approve', requirePerson, decide('approved'))
  .post('/logins/by-code/:userCode/deny', requirePerson, decide('denied'))

  .get('/tokens', requirePerson, async (c) => {
    const admin = Permission.isAdmin(c.get('permissions'))
    const rows = await c.get('tokens').list(admin ? null : c.get('uid'))
    return c.json({ tokens: await Promise.all(rows.map(agentTokenView)) })
  })

  // A person revokes their own tokens (an admin, anyone's); an agent only the one it holds.
  .delete('/tokens/:id', async (c) => {
    const actor = c.get('actor')
    const id = c.req.param('id')
    const tokens = c.get('tokens')
    const row = await tokens.get(id)
    const mayRevoke =
      row !== null &&
      (actor.kind === 'agent'
        ? actor.tokenId === id
        : actor.kind === 'person' &&
          (row.uid === actor.uid || Permission.isAdmin(c.get('permissions'))))
    if (!mayRevoke) {
      if (actor.kind !== 'person' && actor.tokenId !== id) return refusePersonOnly(c)
      return c.json({ error: 'No such agent token' }, 404)
    }
    c.set('audited', true)
    if (row.revokedAt !== null) return c.json({ token: await agentTokenView(row) })
    const revoked = await tokens.revoke(id, await uidHash(actor.uid))
    await c.get('auditLog').record({
      actor,
      action: 'agentTokenRevoked',
      target: `agentToken:${id}`,
      detail: { label: row.label },
    })
    telemetry.trace('agentAccess', 'agent token revoked', { tokenId: id, actorKind: actor.kind })
    return c.json({ token: await agentTokenView(revoked ?? row) })
  })

  .get('/audit', async (c) => {
    const scope = c.req.query('scope') ?? 'agents'
    if (scope !== 'agents' && scope !== 'all') {
      return c.json({ error: 'scope is agents or all' }, 400)
    }
    const sentLimit = c.req.query('limit')
    const limit =
      sentLimit === undefined
        ? STUDIO_AUDIT_PAGE_MAX
        : parseWholeNumber(sentLimit, 1, STUDIO_AUDIT_PAGE_MAX)
    if (limit === null) {
      return c.json({ error: `limit is 1-${STUDIO_AUDIT_PAGE_MAX}` }, 400)
    }
    const entries = await c.get('auditLog').latest({
      actorKinds: scope === 'agents' ? ['agent'] : undefined,
      limit,
    })
    return c.json({ entries })
  })
