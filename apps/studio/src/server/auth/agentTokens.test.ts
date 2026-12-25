import { describe, expect, it } from 'vitest'
import { makeStudioTestD1 } from '../../modules/generation/server/routes/test/registryTestDatabase'
import {
  AGENT_ACCESS_TTL_MS,
  AGENT_LAST_USED_THROTTLE_MS,
  AGENT_LOGIN_TTL_MS,
  AGENT_REFRESH_TTL_MS,
  uidHash,
} from '../../shared/agentAccess'
import { DAY_MS } from '../../shared/kernel'
import { sha256Hex } from '../../shared/kernel'
import { aPlayerUid } from '../../shared/kernel/testing'
import { createStudioDatabase } from '../db/studioClient'
import {
  AgentLoginStore,
  AgentTokenStore,
  LOGINS_WAITING_MOST,
  agentLoginStatus,
  agentTokenView,
  REFRESH_REUSE_REVOKER,
} from './agentTokens'

const T0 = Date.UTC(2026, 9, 4, 12, 0, 0)

const setup = () => {
  const clock = { now: T0 }
  const database = createStudioDatabase(makeStudioTestD1())
  return {
    clock,
    tokens: new AgentTokenStore(database, () => clock.now),
    logins: new AgentLoginStore(database, () => clock.now),
  }
}

describe('AgentTokenStore', () => {
  it('mints a pair it stores only by hash', async () => {
    const { tokens } = setup()
    const { row, grant } = await tokens.mint({ uid: aPlayerUid('u1'), label: 'agent-cli' })

    expect(grant.accessToken).toMatch(/^msa_/)
    expect(grant.refreshToken).toMatch(/^msr_/)
    expect(row.accessHash).toBe(await sha256Hex(grant.accessToken))
    expect(JSON.stringify(row)).not.toContain(grant.accessToken)
    expect(grant.accessExpiresAt).toBe(new Date(T0 + AGENT_ACCESS_TTL_MS).toISOString())
    expect(grant.refreshExpiresAt).toBe(new Date(T0 + AGENT_REFRESH_TTL_MS).toISOString())
  })

  it('verifies an access token until it expires', async () => {
    const { tokens, clock } = setup()
    const { grant } = await tokens.mint({ uid: aPlayerUid('u1'), label: 'agent-cli' })

    expect((await tokens.verifyAccess(grant.accessToken))?.uid).toBe('u1')
    expect(await tokens.verifyAccess('msa_unknown')).toBeNull()
    clock.now = T0 + AGENT_ACCESS_TTL_MS
    expect(await tokens.verifyAccess(grant.accessToken)).toBeNull()
  })

  it('refuses a revoked token at once', async () => {
    const { tokens } = setup()
    const { row, grant } = await tokens.mint({ uid: aPlayerUid('u1'), label: 'agent-cli' })

    await tokens.revoke(row.id, 'abcd1234')

    expect(await tokens.verifyAccess(grant.accessToken)).toBeNull()
    expect((await tokens.get(row.id))?.revokedBy).toBe('abcd1234')
  })

  it('marks a token used at most every five minutes', async () => {
    const { tokens, clock } = setup()
    const { row, grant } = await tokens.mint({ uid: aPlayerUid('u1'), label: 'agent-cli' })

    await tokens.verifyAccess(grant.accessToken)
    clock.now = T0 + AGENT_LAST_USED_THROTTLE_MS - 1
    await tokens.verifyAccess(grant.accessToken)
    expect((await tokens.get(row.id))?.lastUsedAt).toBe(new Date(T0).toISOString())

    clock.now = T0 + AGENT_LAST_USED_THROTTLE_MS
    await tokens.verifyAccess(grant.accessToken)
    expect((await tokens.get(row.id))?.lastUsedAt).toBe(new Date(clock.now).toISOString())
  })

  it('trades a refresh token for a new pair, retiring the old access token', async () => {
    const { tokens, clock } = setup()
    const { grant } = await tokens.mint({ uid: aPlayerUid('u1'), label: 'agent-cli' })
    clock.now = T0 + AGENT_ACCESS_TTL_MS + 1

    const outcome = await tokens.refresh(grant.refreshToken)

    expect(outcome.ok).toBe(true)
    if (!outcome.ok) return
    expect(outcome.grant.tokenId).toBe(grant.tokenId)
    expect(outcome.grant.refreshToken).not.toBe(grant.refreshToken)
    expect(await tokens.verifyAccess(outcome.grant.accessToken)).not.toBeNull()
    expect(await tokens.verifyAccess(grant.accessToken)).toBeNull()
  })

  it('revokes the token when a traded refresh token comes back', async () => {
    const { tokens } = setup()
    const { grant } = await tokens.mint({ uid: aPlayerUid('u1'), label: 'agent-cli' })
    const first = await tokens.refresh(grant.refreshToken)

    const reuse = await tokens.refresh(grant.refreshToken)

    expect(reuse).toMatchObject({
      ok: false,
      reused: { id: grant.tokenId, revokedBy: REFRESH_REUSE_REVOKER },
    })
    if (first.ok)
      expect(await tokens.refresh(first.grant.refreshToken)).toEqual({ ok: false, reused: null })
    // Sent again, the copy is told of no second time, so it adds nothing to the audit log.
    expect(await tokens.refresh(grant.refreshToken)).toEqual({ ok: false, reused: null })
  })

  it('refuses an unknown or expired refresh token', async () => {
    const { tokens, clock } = setup()
    const { grant } = await tokens.mint({ uid: aPlayerUid('u1'), label: 'agent-cli' })

    expect(await tokens.refresh('msr_unknown')).toEqual({ ok: false, reused: null })
    clock.now = T0 + AGENT_REFRESH_TTL_MS
    expect(await tokens.refresh(grant.refreshToken)).toEqual({ ok: false, reused: null })
  })

  it("lists one operator's tokens, or everyone's", async () => {
    const { tokens, clock } = setup()
    await tokens.mint({ uid: aPlayerUid('u1'), label: 'a' })
    clock.now += 1000
    await tokens.mint({ uid: aPlayerUid('u2'), label: 'b' })

    expect((await tokens.list(aPlayerUid('u1'))).map((row) => row.label)).toEqual(['a'])
    expect((await tokens.list(null)).map((row) => row.label)).toEqual(['b', 'a'])
  })

  it('shows a token without its hashes', async () => {
    const { tokens } = setup()
    const { row } = await tokens.mint({ uid: aPlayerUid('u1'), label: 'agent-cli' })

    const view = await agentTokenView(row)

    expect(view).toEqual({
      id: row.id,
      label: 'agent-cli',
      uidHash: await uidHash(aPlayerUid('u1')),
      createdAt: row.createdAt,
      lastUsedAt: null,
      accessExpiresAt: row.accessExpiresAt,
      refreshExpiresAt: row.refreshExpiresAt,
      revokedAt: null,
    })
  })
})

describe('AgentLoginStore', () => {
  it('creates a pending request found by its code and its device code', async () => {
    const { logins } = setup()
    const created = await logins.create({ label: 'agent-cli', askedFrom: null })
    if (!created) throw new Error('no request')

    expect(created.row.userCode).toMatch(/^[A-Z]{4}-[A-Z]{4}$/)
    expect((await logins.byCode(created.row.userCode))?.id).toBe(created.row.id)
    expect((await logins.byDeviceCode(created.row.id, created.deviceCode))?.id).toBe(created.row.id)
    expect(await logins.byDeviceCode(created.row.id, 'msd_wrong')).toBeNull()
    expect((await logins.pending()).map((row) => row.id)).toEqual([created.row.id])
  })

  it('takes no more once the most wait, and goes on when those have expired', async () => {
    const { logins, clock } = setup()
    const ask = () => logins.create({ label: 'agent-cli', askedFrom: null })
    for (let index = 0; index < LOGINS_WAITING_MOST; index += 1) await ask()
    expect(await ask()).toBeNull()
    clock.now += AGENT_LOGIN_TTL_MS
    expect(await ask()).not.toBeNull()
  })

  it('expires a request after ten minutes', async () => {
    const { logins, clock } = setup()
    const created = await logins.create({ label: 'agent-cli', askedFrom: null })
    if (!created) throw new Error('no request')

    clock.now = T0 + AGENT_LOGIN_TTL_MS
    expect(agentLoginStatus(created.row, clock.now)).toBe('expired')
    expect(await logins.pending()).toEqual([])
  })

  it('decides a pending request once', async () => {
    const { logins } = setup()
    const created = await logins.create({ label: 'agent-cli', askedFrom: null })
    if (!created) throw new Error('no request')

    expect(await logins.decide(created.row.id, aPlayerUid('u1'), 'approved')).toBe(true)
    expect(await logins.decide(created.row.id, aPlayerUid('u1'), 'denied')).toBe(false)
    expect((await logins.byCode(created.row.userCode))?.uid).toBe('u1')
  })

  it('spends an approved request once', async () => {
    const { logins } = setup()
    const created = await logins.create({ label: 'agent-cli', askedFrom: null })
    if (!created) throw new Error('no request')
    await logins.decide(created.row.id, aPlayerUid('u1'), 'approved')

    expect(await logins.spend(created.row.id)).toBe(true)
    expect(await logins.spend(created.row.id)).toBe(false)
    await logins.recordToken(created.row.id, 't1')
    expect(await logins.byCode(created.row.userCode)).toMatchObject({
      status: 'spent',
      tokenId: 't1',
    })
  })

  it('never spends a pending or denied request', async () => {
    const { logins } = setup()
    const created = await logins.create({ label: 'agent-cli', askedFrom: null })
    if (!created) throw new Error('no request')

    expect(await logins.spend(created.row.id)).toBe(false)
    await logins.decide(created.row.id, aPlayerUid('u1'), 'denied')
    expect(await logins.spend(created.row.id)).toBe(false)
  })

  it('deletes requests older than a day when creating one', async () => {
    const { logins, clock } = setup()
    const old = await logins.create({ label: 'old', askedFrom: null })
    clock.now = T0 + DAY_MS + 1
    await logins.create({ label: 'new', askedFrom: null })

    expect(await logins.byCode(old?.row.userCode ?? '')).toBeNull()
  })
})
