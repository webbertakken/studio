/**
 * The public agent sign-in routes (docs/specs/015-studio/agent-access.md#the-studio-cli):
 * start a sign-in request, poll it, refresh a token pair. Each is rate-limited; none needs a session.
 */

import { Hono, type Context } from 'hono'
import { agentLoginStatus } from '../../../../server/auth/agentTokens'
import { requestPlace } from '../../../../server/auth/requestPlace'
import { withinNetworkRate } from '../../../../server/network'
import { strangerFields } from '../../../../server/shared/strangerBody'
import {
  AGENT_DEFAULT_LABEL,
  AGENT_LABEL_MAX,
  AGENT_LOGIN_POLL_INTERVAL_MS,
  StudioActor,
  type AgentLoginStart,
} from '../../../../shared/agentAccess'
import { telemetry } from '../../../../shared/telemetry'
import type { AccessPublicApp } from './types'

const LABEL_PATTERN = new RegExp(`^[\\w .@:-]{1,${AGENT_LABEL_MAX}}$`)

/** Whether this network may do `what` once more. */
const withinRate = (c: Context<AccessPublicApp>, what: string): Promise<boolean> =>
  withinNetworkRate(c.env.REGISTER_REQUEST_RATE_LIMIT, what, c.req.raw)

/** Whether a sign-in request may be polled once more: each has its own pace, so one guessed at is not guessed fast. */
const mayPoll = async (c: Context<AccessPublicApp>, loginId: string): Promise<boolean> => {
  const decision = await c.env.REGISTER_REQUEST_RATE_LIMIT?.limit({ key: `agent-poll:${loginId}` })
  if (decision?.success === false) telemetry.trace('agentAccess', 'polled too fast')
  return decision?.success ?? true
}

const tooMany = (c: Context<AccessPublicApp>) =>
  c.json({ error: 'Too many requests; try again in a minute', code: 'rateLimited' }, 429)

export const accessPublicRoutes = new Hono<AccessPublicApp>()
  .post('/logins', async (c) => {
    if (!(await withinRate(c, 'agent-login'))) return tooMany(c)
    const { label: rawLabel } = await strangerFields(c.req.raw)
    const label = rawLabel === undefined ? AGENT_DEFAULT_LABEL : rawLabel
    if (typeof label !== 'string' || !LABEL_PATTERN.test(label.trim())) {
      return c.json(
        {
          error: `A label is 1-${AGENT_LABEL_MAX} letters, digits, spaces or _ . @ : -`,
          code: 'labelInvalid',
        },
        400,
      )
    }
    const created = await c.get('logins').create({
      label: label.trim(),
      askedFrom: requestPlace(c.req.raw),
    })
    if (!created) return c.json({ error: 'No sign-in code was free; try again' }, 503)
    telemetry.trace('agentAccess', 'sign-in requested', { loginId: created.row.id })
    const start: AgentLoginStart = {
      loginId: created.row.id,
      deviceCode: created.deviceCode,
      userCode: created.row.userCode,
      verificationUrl: `${new URL(c.req.url).origin}/agents?code=${created.row.userCode}`,
      expiresAt: created.row.expiresAt,
      intervalMs: AGENT_LOGIN_POLL_INTERVAL_MS,
    }
    return c.json(start, 201)
  })

  .post('/logins/:loginId/poll', async (c) => {
    const loginId = c.req.param('loginId')
    if (!(await mayPoll(c, loginId))) return tooMany(c)
    const { deviceCode } = await strangerFields(c.req.raw)
    const logins = c.get('logins')
    const login =
      typeof deviceCode === 'string' ? await logins.byDeviceCode(loginId, deviceCode) : null
    if (!login) return c.json({ error: 'No such sign-in request', code: 'loginUnknown' }, 404)
    const status = agentLoginStatus(login, Date.now())
    if (status === 'pending') {
      return c.json({ status, intervalMs: AGENT_LOGIN_POLL_INTERVAL_MS }, 202)
    }
    if (status !== 'approved' || login.uid === null || !(await logins.spend(login.id))) {
      return c.json({ status: status === 'approved' ? 'spent' : status }, 410)
    }
    const { row, grant } = await c.get('tokens').mint({ uid: login.uid, label: login.label })
    await logins.recordToken(login.id, row.id)
    await c.get('auditLog').record({
      actor: await StudioActor.agent({ uid: row.uid, label: row.label, tokenId: row.id }),
      action: 'agentTokenMinted',
      target: `agentToken:${row.id}`,
      detail: { label: row.label, loginUserCode: login.userCode },
    })
    telemetry.trace('agentAccess', 'agent token minted', { tokenId: row.id })
    return c.json(grant, 200)
  })

  .post('/tokens/refresh', async (c) => {
    if (!(await withinRate(c, 'agent-refresh'))) return tooMany(c)
    const { refreshToken } = await strangerFields(c.req.raw)
    const refused = () =>
      c.json(
        {
          error: 'Refresh token invalid, expired or revoked; run yarn studio auth login',
          code: 'refreshInvalid',
        },
        401,
      )
    if (typeof refreshToken !== 'string') return refused()
    const outcome = await c.get('tokens').refresh(refreshToken)
    if (outcome.ok) {
      telemetry.trace('agentAccess', 'agent token refreshed', { tokenId: outcome.row.id })
      return c.json(outcome.grant)
    }
    if (outcome.reused) {
      const { reused } = outcome
      telemetry.degraded('agentAccess', 'refresh token reused; agent token revoked', {
        tokenId: reused.id,
      })
      await c.get('auditLog').record({
        actor: await StudioActor.agent({
          uid: reused.uid,
          label: reused.label,
          tokenId: reused.id,
        }),
        action: 'agentTokenReuseRefused',
        target: `agentToken:${reused.id}`,
        detail: { label: reused.label },
      })
    }
    return refused()
  })
