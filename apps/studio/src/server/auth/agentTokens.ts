/**
 * Agent tokens and sign-in requests (docs/specs/015-studio/agent-access.md#agent-tokens).
 * Only SHA-256 hashes of access tokens, refresh tokens and device codes are stored; the secrets are
 * handed out once.
 */

import { and, desc, eq, lt, sql } from 'drizzle-orm'
import {
  AGENT_ACCESS_TOKEN_PREFIX,
  AGENT_ACCESS_TTL_MS,
  AGENT_DEVICE_CODE_PREFIX,
  AGENT_LAST_USED_THROTTLE_MS,
  AGENT_LOGIN_RETENTION_MS,
  AGENT_LOGIN_TTL_MS,
  AGENT_REFRESH_TOKEN_PREFIX,
  AGENT_REFRESH_TTL_MS,
  newSecret,
  uidHash,
  UserCode,
  AGENT_LOGIN_STATUSES,
  type AgentLoginStatus,
  type AgentLoginView,
  type AgentTokenGrant,
  type AgentTokenView,
} from '../../shared/agentAccess'
import { type PlayerUid, memberOf } from '../../shared/kernel'
import { sha256Hex } from '../../shared/kernel'
import { telemetry } from '../../shared/telemetry'
import type { StudioDatabase } from '../db/studioClient'
import {
  studioAgentLogins,
  studioAgentTokens,
  type StudioAgentLoginRow,
  type StudioAgentTokenRow,
} from '../db/studioSchema'

/** Sign-in requests that may wait for a member at once: anyone may ask, and each is a row. */
export const LOGINS_WAITING_MOST = 500

/** Attempts at a user code that no pending request holds before giving up. */
const USER_CODE_DRAWS = 5

const iso = (ms: number): string => new Date(ms).toISOString()

/** Who revoked a token for reusing its refresh token. */
export const REFRESH_REUSE_REVOKER = 'refresh-reuse'

export type RefreshOutcome =
  | { readonly ok: true; readonly row: StudioAgentTokenRow; readonly grant: AgentTokenGrant }
  | { readonly ok: false; readonly reused: StudioAgentTokenRow | null }

export class AgentTokenStore {
  private readonly database: StudioDatabase
  private readonly now: () => number

  constructor(database: StudioDatabase, now: () => number = Date.now) {
    this.database = database
    this.now = now
  }

  /** A fresh token pair for `uid`, stored by its hashes. */
  async mint(input: { readonly uid: PlayerUid; readonly label: string }): Promise<{
    readonly row: StudioAgentTokenRow
    readonly grant: AgentTokenGrant
  }> {
    const now = this.now()
    const accessToken = newSecret(AGENT_ACCESS_TOKEN_PREFIX)
    const refreshToken = newSecret(AGENT_REFRESH_TOKEN_PREFIX)
    const row: StudioAgentTokenRow = {
      id: crypto.randomUUID(),
      uid: input.uid,
      label: input.label,
      accessHash: await sha256Hex(accessToken),
      accessExpiresAt: iso(now + AGENT_ACCESS_TTL_MS),
      refreshHash: await sha256Hex(refreshToken),
      previousRefreshHash: null,
      refreshExpiresAt: iso(now + AGENT_REFRESH_TTL_MS),
      createdAt: iso(now),
      lastUsedAt: null,
      revokedAt: null,
      revokedBy: null,
    }
    await this.database.insert(studioAgentTokens).values(row).run()
    return { row, grant: grantOf(row, accessToken, refreshToken) }
  }

  /** The active token an access token names, or null; marks it used at most every five minutes. */
  async verifyAccess(accessToken: string): Promise<StudioAgentTokenRow | null> {
    const row = await this.database
      .select()
      .from(studioAgentTokens)
      .where(eq(studioAgentTokens.accessHash, await sha256Hex(accessToken)))
      .get()
    const now = this.now()
    if (row?.revokedAt !== null || row.accessExpiresAt <= iso(now)) return null
    const lastUsed = row.lastUsedAt ? Date.parse(row.lastUsedAt) : 0
    if (now - lastUsed >= AGENT_LAST_USED_THROTTLE_MS) {
      await this.database
        .update(studioAgentTokens)
        .set({ lastUsedAt: iso(now) })
        .where(eq(studioAgentTokens.id, row.id))
        .run()
      return { ...row, lastUsedAt: iso(now) }
    }
    return row
  }

  /**
   * Trades a refresh token for a new pair. A refresh token already traded revokes its token: one
   * copy of it was stolen.
   */
  async refresh(refreshToken: string): Promise<RefreshOutcome> {
    const hash = await sha256Hex(refreshToken)
    const now = this.now()
    const row = await this.database
      .select()
      .from(studioAgentTokens)
      .where(eq(studioAgentTokens.refreshHash, hash))
      .get()
    if (!row) {
      const reused = await this.database
        .select()
        .from(studioAgentTokens)
        .where(eq(studioAgentTokens.previousRefreshHash, hash))
        .get()
      // Told once: a copy sent again after its token was revoked is no news, and writes nothing.
      if (!reused || reused.revokedAt !== null) return { ok: false, reused: null }
      const revoked = (await this.revoke(reused.id, REFRESH_REUSE_REVOKER)) ?? reused
      return { ok: false, reused: revoked }
    }
    if (row.revokedAt !== null || row.refreshExpiresAt <= iso(now))
      return { ok: false, reused: null }
    const accessToken = newSecret(AGENT_ACCESS_TOKEN_PREFIX)
    const nextRefreshToken = newSecret(AGENT_REFRESH_TOKEN_PREFIX)
    const next: StudioAgentTokenRow = {
      ...row,
      accessHash: await sha256Hex(accessToken),
      accessExpiresAt: iso(now + AGENT_ACCESS_TTL_MS),
      refreshHash: await sha256Hex(nextRefreshToken),
      previousRefreshHash: hash,
      refreshExpiresAt: iso(now + AGENT_REFRESH_TTL_MS),
      lastUsedAt: iso(now),
    }
    // Conditional on the hash just read, so two refreshes racing with one token mint one pair.
    const updated = await this.database
      .update(studioAgentTokens)
      .set(next)
      .where(and(eq(studioAgentTokens.id, row.id), eq(studioAgentTokens.refreshHash, hash)))
      .returning({ id: studioAgentTokens.id })
      .all()
    if (updated.length === 0) return { ok: false, reused: null }
    return { ok: true, row: next, grant: grantOf(next, accessToken, nextRefreshToken) }
  }

  /** Revokes a token; null when there is none. Revoking a revoked token changes nothing. */
  async revoke(id: string, revokedBy: string): Promise<StudioAgentTokenRow | null> {
    const row = await this.get(id)
    if (row?.revokedAt !== null) return row
    const revoked = { ...row, revokedAt: iso(this.now()), revokedBy }
    await this.database
      .update(studioAgentTokens)
      .set({ revokedAt: revoked.revokedAt, revokedBy })
      .where(eq(studioAgentTokens.id, id))
      .run()
    return revoked
  }

  async get(id: string): Promise<StudioAgentTokenRow | null> {
    return (
      (await this.database
        .select()
        .from(studioAgentTokens)
        .where(eq(studioAgentTokens.id, id))
        .get()) ?? null
    )
  }

  /** Every token of `uid` (or every token, for null), newest first. */
  async list(uid: PlayerUid | null): Promise<StudioAgentTokenRow[]> {
    return this.database
      .select()
      .from(studioAgentTokens)
      .where(uid === null ? undefined : eq(studioAgentTokens.uid, uid))
      .orderBy(desc(studioAgentTokens.createdAt))
      .all()
  }
}

const grantOf = (
  row: StudioAgentTokenRow,
  accessToken: string,
  refreshToken: string,
): AgentTokenGrant => ({
  tokenId: row.id,
  label: row.label,
  accessToken,
  accessExpiresAt: row.accessExpiresAt,
  refreshToken,
  refreshExpiresAt: row.refreshExpiresAt,
})

/** A token as the studio shows it: never a hash. */
export const agentTokenView = async (row: StudioAgentTokenRow): Promise<AgentTokenView> => ({
  id: row.id,
  label: row.label,
  uidHash: await uidHash(row.uid),
  createdAt: row.createdAt,
  lastUsedAt: row.lastUsedAt,
  accessExpiresAt: row.accessExpiresAt,
  refreshExpiresAt: row.refreshExpiresAt,
  revokedAt: row.revokedAt,
})

/** A sign-in request's status, with expiry derived. */
export const agentLoginStatus = (row: StudioAgentLoginRow, nowMs: number): AgentLoginStatus => {
  // A status this build does not know grants nothing: it reads as expired.
  const status = memberOf(AGENT_LOGIN_STATUSES, row.status) ?? 'expired'
  if ((status === 'pending' || status === 'approved') && row.expiresAt <= iso(nowMs))
    return 'expired'
  return status
}

export const agentLoginView = (row: StudioAgentLoginRow, nowMs: number): AgentLoginView => ({
  userCode: row.userCode,
  label: row.label,
  askedFrom: row.askedFrom,
  status: agentLoginStatus(row, nowMs),
  createdAt: row.createdAt,
  expiresAt: row.expiresAt,
})

export class AgentLoginStore {
  private readonly database: StudioDatabase
  private readonly now: () => number

  constructor(database: StudioDatabase, now: () => number = Date.now) {
    this.database = database
    this.now = now
  }

  /** A new pending request and its device code (handed out once); null when no code was free or too many wait. */
  async create({ label, askedFrom }: Pick<StudioAgentLoginRow, 'label' | 'askedFrom'>): Promise<{
    row: StudioAgentLoginRow
    deviceCode: string
  } | null> {
    const now = this.now()
    await this.database
      .delete(studioAgentLogins)
      .where(lt(studioAgentLogins.createdAt, iso(now - AGENT_LOGIN_RETENTION_MS)))
      .run()
    for (let draw = 0; draw < USER_CODE_DRAWS; draw += 1) {
      const userCode = UserCode.generate()
      if (await this.pendingByCode(userCode)) continue
      const deviceCode = newSecret(AGENT_DEVICE_CODE_PREFIX)
      const row: StudioAgentLoginRow = {
        id: crypto.randomUUID(),
        deviceCodeHash: await sha256Hex(deviceCode),
        userCode,
        label,
        askedFrom,
        status: 'pending',
        uid: null,
        tokenId: null,
        createdAt: iso(now),
        expiresAt: iso(now + AGENT_LOGIN_TTL_MS),
        decidedAt: null,
      }
      const written = await this.database.run(sql`
        INSERT INTO studioAgentLogins
          (id, deviceCodeHash, userCode, label, askedFrom, status, createdAt, expiresAt)
        SELECT ${row.id}, ${row.deviceCodeHash}, ${userCode}, ${label}, ${askedFrom}, ${row.status},
          ${row.createdAt}, ${row.expiresAt}
        WHERE (SELECT COUNT(*) FROM studioAgentLogins WHERE status = 'pending' AND expiresAt > ${iso(now)})
          < ${LOGINS_WAITING_MOST}
      `)
      if (written.meta.changes === 1) return { row, deviceCode }
      telemetry.degraded('agentAccess', 'too many sign-in requests wait already', {
        most: LOGINS_WAITING_MOST,
      })
      return null
    }
    telemetry.degraded('agentAccess', 'no free user code', { draws: USER_CODE_DRAWS })
    return null
  }

  /** The newest request holding `userCode`. */
  async byCode(userCode: string): Promise<StudioAgentLoginRow | null> {
    return (
      (await this.database
        .select()
        .from(studioAgentLogins)
        .where(eq(studioAgentLogins.userCode, userCode))
        .orderBy(desc(studioAgentLogins.createdAt))
        .get()) ?? null
    )
  }

  private async pendingByCode(userCode: string): Promise<boolean> {
    const row = await this.byCode(userCode)
    return row !== null && agentLoginStatus(row, this.now()) === 'pending'
  }

  /** The request `loginId` names, when `deviceCode` is its device code. */
  async byDeviceCode(loginId: string, deviceCode: string): Promise<StudioAgentLoginRow | null> {
    const row = await this.database
      .select()
      .from(studioAgentLogins)
      .where(eq(studioAgentLogins.id, loginId))
      .get()
    if (!row || row.deviceCodeHash !== (await sha256Hex(deviceCode))) return null
    return row
  }

  /** Every request still waiting, newest first. */
  async pending(): Promise<StudioAgentLoginRow[]> {
    const rows = await this.database
      .select()
      .from(studioAgentLogins)
      .where(eq(studioAgentLogins.status, 'pending'))
      .orderBy(desc(studioAgentLogins.createdAt))
      .all()
    return rows.filter((row) => agentLoginStatus(row, this.now()) === 'pending')
  }

  /** Approves or denies a pending request for `uid`; false when it was no longer pending. */
  async decide(id: string, uid: PlayerUid, decision: 'approved' | 'denied'): Promise<boolean> {
    const decided = await this.database
      .update(studioAgentLogins)
      .set({ status: decision, uid, decidedAt: iso(this.now()) })
      .where(and(eq(studioAgentLogins.id, id), eq(studioAgentLogins.status, 'pending')))
      .returning({ id: studioAgentLogins.id })
      .all()
    return decided.length === 1
  }

  /** Spends an approved request; false when another poll spent it first. */
  async spend(id: string): Promise<boolean> {
    const spent = await this.database
      .update(studioAgentLogins)
      .set({ status: 'spent' })
      .where(and(eq(studioAgentLogins.id, id), eq(studioAgentLogins.status, 'approved')))
      .returning({ id: studioAgentLogins.id })
      .all()
    return spent.length === 1
  }

  /** Names the token a spent request minted. */
  async recordToken(id: string, tokenId: string): Promise<void> {
    await this.database
      .update(studioAgentLogins)
      .set({ tokenId })
      .where(eq(studioAgentLogins.id, id))
      .run()
  }
}
