// Who may call the studio's API (architecture.md, Auth; team.md, Agents): a member by session, an
// agent by a token a member approved, capped below the owner; nobody else.
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'
import { aPlayerUid } from '../../shared/kernel/testing'
import { OWNER_EMAIL, startStudioWorker, type StudioWorker } from '../../test/worker/studioWorker'
import { createStudioDatabase } from '../db/studioClient'
import { AgentTokenStore } from './agentTokens'
import { resolveStudioAccess } from './studioAccess'

let worker: StudioWorker
let ownerCookie: string
let ownerId: string

const requestWith = (headers: Record<string, string>) =>
  new Request('http://localhost:5400/api/v1/generation/jobs/all', { headers })

const agentTokenFor = async (uid: string) =>
  (
    await new AgentTokenStore(createStudioDatabase(worker.env.STUDIO_DB)).mint({
      uid: aPlayerUid(uid),
      label: 'test agent',
    })
  ).grant.accessToken

beforeAll(async () => {
  worker = await startStudioWorker()
  ownerCookie = await worker.signIn(OWNER_EMAIL)
  const me = await worker.request('/api/v1/me', { cookie: ownerCookie })
  ownerId = (await me.json<{ id: string }>()).id
})

afterAll(() => worker.dispose())

describe('resolveStudioAccess', () => {
  it('admits a member by session, as a person with their role', async () => {
    const access = await resolveStudioAccess(worker.env, requestWith({ cookie: ownerCookie }))

    expect(access).toMatchObject({ ok: true, uid: ownerId, role: 'owner' })
    expect(access.ok && access.actor.kind).toBe('person')
  })

  it('asks the database once for a member, the session with its person', async () => {
    const asked = vi.spyOn(worker.env.STUDIO_DB, 'prepare')

    await resolveStudioAccess(worker.env, requestWith({ cookie: ownerCookie }))

    expect(asked).toHaveBeenCalledTimes(1)
    asked.mockRestore()
  })

  it("admits an agent by its token, as an agent, never with the owner's role", async () => {
    const token = await agentTokenFor(ownerId)

    const access = await resolveStudioAccess(
      worker.env,
      requestWith({ authorization: `Bearer ${token}` }),
    )

    expect(access).toMatchObject({ ok: true, uid: ownerId, role: 'member' })
    expect(access.ok && access.actor.kind).toBe('agent')
  })

  it('refuses an agent whose member is no longer on the team', async () => {
    const token = await agentTokenFor('someone-who-left')

    const access = await resolveStudioAccess(
      worker.env,
      requestWith({ authorization: `Bearer ${token}` }),
    )

    expect(access).toMatchObject({ ok: false, status: 401, code: 'agentTokenInvalid' })
  })

  it('refuses a caller without a session or a token', async () => {
    expect(await resolveStudioAccess(worker.env, requestWith({}))).toMatchObject({
      ok: false,
      status: 401,
      code: 'signed_out',
    })
  })

  it('refuses an unknown agent token', async () => {
    const access = await resolveStudioAccess(
      worker.env,
      requestWith({ authorization: 'Bearer msa_not-a-real-token' }),
    )

    expect(access).toMatchObject({ ok: false, status: 401, code: 'agentTokenInvalid' })
  })
})
