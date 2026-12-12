import { mkdtemp } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { AgentTokenGrant } from '../../src/shared/agentAccess/index'
import { MINUTE_MS } from '../../src/shared/kernel'
import { anything } from '../../src/shared/kernel/testing'
import { AgentSession, storedFrom } from './agentSession'
import { TokenFile } from './tokenFile'

const STUDIO = 'https://studio.test'
const T0 = Date.UTC(2026, 9, 4, 12, 0, 0)

const grant = (n: number, accessUntil = T0 + 60 * MINUTE_MS): AgentTokenGrant => ({
  tokenId: 't1',
  label: 'agent-cli',
  accessToken: `msa_${n}`,
  accessExpiresAt: new Date(accessUntil).toISOString(),
  refreshToken: `msr_${n}`,
  refreshExpiresAt: new Date(T0 + 30 * 24 * 60 * MINUTE_MS).toISOString(),
})

let file: TokenFile
let clock: { now: number }
let fetchImpl: ReturnType<typeof vi.fn>
let refreshes: number
beforeEach(async () => {
  file = new TokenFile(join(await mkdtemp(join(tmpdir(), 'studio-session-')), 'token'))
  clock = { now: T0 }
  refreshes = 0
  fetchImpl = vi.fn(async (_url: string, init: RequestInit) => {
    refreshes += 1
    const { refreshToken } = JSON.parse(init.body as string) as { refreshToken: string }
    const next = Number(refreshToken.slice(4)) + 1
    return Response.json(grant(next, clock.now + 60 * MINUTE_MS))
  })
})

const session = () =>
  new AgentSession({
    studio: STUDIO,
    file,
    fetchImpl: fetchImpl as typeof fetch,
    now: () => clock.now,
  })

describe('AgentSession', () => {
  it('hands out a fresh access token without refreshing', async () => {
    await file.write(storedFrom(STUDIO, grant(1)))
    expect(await session().get()).toBe('msa_1')
    expect(refreshes).toBe(0)
  })

  it('refreshes within five minutes of expiry, and stores the new pair', async () => {
    await file.write(storedFrom(STUDIO, grant(1)))
    clock.now = T0 + 56 * MINUTE_MS

    expect(await session().get()).toBe('msa_2')
    expect(fetchImpl).toHaveBeenCalledWith(`${STUDIO}/api/v1/agents/tokens/refresh`, anything())
    expect((await file.read())?.refreshToken).toBe('msr_2')
  })

  it('uses a pair another process refreshed meanwhile, instead of trading the old one again', async () => {
    await file.write(storedFrom(STUDIO, grant(1)))
    clock.now = T0 + 56 * MINUTE_MS
    const first = session()
    const second = session()

    expect(await Promise.all([first.get(), second.get()])).toEqual(['msa_2', 'msa_2'])
    expect(refreshes).toBe(1)
  })

  it('refreshes once a refused token is invalidated', async () => {
    await file.write(storedFrom(STUDIO, grant(1)))
    const agent = session()
    await agent.get()

    agent.invalidate()

    expect(await agent.get()).toBe('msa_2')
  })

  it('asks for a sign-in when there is no token, or one for another studio', async () => {
    await expect(session().get()).rejects.toMatchObject({
      kind: 'auth',
      fix: 'yarn studio auth login',
    })
    await file.write(storedFrom('https://elsewhere.test', grant(1)))
    await expect(session().get()).rejects.toMatchObject({
      kind: 'auth',
      fix: `yarn studio auth login --studio ${STUDIO}`,
    })
  })

  it('forgets the token when the studio refuses its refresh', async () => {
    await file.write(storedFrom(STUDIO, grant(1)))
    clock.now = T0 + 56 * MINUTE_MS
    fetchImpl.mockResolvedValueOnce(Response.json({ error: 'revoked' }, { status: 401 }))

    await expect(session().get()).rejects.toMatchObject({ kind: 'auth', status: 401 })
    expect(await file.read()).toBeNull()
  })

  it('asks for a sign-in once the refresh token expired, sending nothing', async () => {
    await file.write(storedFrom(STUDIO, grant(1)))
    clock.now = T0 + 31 * 24 * 60 * MINUTE_MS

    await expect(session().get()).rejects.toMatchObject({ kind: 'auth' })
    expect(refreshes).toBe(0)
  })
})
