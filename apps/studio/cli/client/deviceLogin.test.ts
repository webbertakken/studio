import { describe, expect, it, vi } from 'vitest'
import type { AgentLoginStart, AgentTokenGrant } from '../../src/shared/agentAccess/index'
import { deviceLogin } from './deviceLogin'

const start: AgentLoginStart = {
  loginId: 'l1',
  deviceCode: 'msd_x',
  userCode: 'BCDF-GHJK',
  verificationUrl: 'https://studio.test/agents?code=BCDF-GHJK',
  expiresAt: '2026-10-04T12:10:00.000Z',
  intervalMs: 6000,
}

const grant: AgentTokenGrant = {
  tokenId: 't1',
  label: 'agent-cli',
  accessToken: 'msa_1',
  accessExpiresAt: '2026-10-04T13:00:00.000Z',
  refreshToken: 'msr_1',
  refreshExpiresAt: '2026-11-04T12:00:00.000Z',
}

const studioAnswering = (...polls: Response[]) =>
  vi.fn(async (url: string) =>
    url.endsWith('/logins') ? Response.json(start, { status: 201 }) : polls.shift()!,
  )

describe('deviceLogin', () => {
  it('shows the code, waits while pending and answers the grant', async () => {
    const fetchImpl = studioAnswering(
      Response.json({ status: 'pending' }, { status: 202 }),
      Response.json(grant),
    )
    const onStart = vi.fn()
    const waits: number[] = []

    const answer = await deviceLogin({
      studio: 'https://studio.test',
      label: 'agent-cli',
      onStart,
      fetchImpl: fetchImpl as typeof fetch,
      sleepImpl: async (ms) => void waits.push(ms),
    })

    expect(answer).toEqual(grant)
    expect(onStart).toHaveBeenCalledWith(start)
    expect(waits).toEqual([6000, 6000])
    expect(fetchImpl.mock.calls[1]?.[0]).toBe('https://studio.test/api/v1/agents/logins/l1/poll')
  })

  it('ends with the reason when the request is denied or expires', async () => {
    for (const status of ['denied', 'expired'] as const) {
      const fetchImpl = studioAnswering(Response.json({ status }, { status: 410 }))
      await expect(
        deviceLogin({
          studio: 'https://studio.test',
          onStart: () => {},
          fetchImpl: fetchImpl as typeof fetch,
          sleepImpl: async () => {},
        }),
      ).rejects.toMatchObject({ kind: 'auth', fix: 'yarn studio auth login' })
    }
  })
})

describe('deviceLogin, a grant that does not read', () => {
  it('names the poll and the field the grant fails on', async () => {
    const fetchImpl = studioAnswering(Response.json({ tokenId: 't1' }))
    await expect(
      deviceLogin({
        studio: 'https://studio.test',
        onStart: () => {},
        fetchImpl: fetchImpl as typeof fetch,
        sleepImpl: async () => {},
      }),
    ).rejects.toMatchObject({
      kind: 'unexpected',
      message:
        'POST /api/v1/agents/logins/l1/poll: the answer does not read: label: Expected string, got undefined',
    })
  })
})

describe('deviceLogin through a network blip', () => {
  it('keeps polling after a failed poll', async () => {
    let polls = 0
    const fetchImpl = vi.fn(async (url: string) => {
      if (url.endsWith('/logins')) return Response.json(start, { status: 201 })
      polls += 1
      if (polls === 1) throw new TypeError('fetch failed')
      return Response.json(grant)
    })

    const answer = await deviceLogin({
      studio: 'https://studio.test',
      onStart: () => {},
      fetchImpl: fetchImpl as typeof fetch,
      sleepImpl: async () => {},
    })

    expect(answer).toEqual(grant)
    expect(polls).toBe(2)
  })
})
