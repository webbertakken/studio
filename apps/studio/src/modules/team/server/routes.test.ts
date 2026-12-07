// Rules: team.md (Members, Audit log); architecture.md (Admission, Sign in for development);
// public-api.md (Shape, Members, Invites, Invite link).
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import {
  OWNER_EMAIL,
  type StudioWorker,
  startStudioWorker,
} from '../../../test/worker/studioWorker'

let worker: StudioWorker
let ownerCookie: string

const json = async (response: Response): Promise<unknown> => response.json()

const invite = async (email: string, role: 'owner' | 'member' = 'member') => {
  const response = await worker.request('/api/v1/invites', {
    method: 'POST',
    cookie: ownerCookie,
    body: JSON.stringify({ email, role }),
  })
  expect(response.status).toBe(201)
  return response.json<{ invite: { id: string }; link: string }>()
}

const memberId = async (email: string): Promise<string> => {
  const members = (await json(
    await worker.request('/api/v1/members', { cookie: ownerCookie }),
  )) as {
    items: Array<{ id: string; email: string }>
  }
  return members.items.find((member) => member.email === email)!.id
}

beforeAll(async () => {
  worker = await startStudioWorker()
  ownerCookie = await worker.signIn(OWNER_EMAIL)
})

afterAll(async () => {
  await worker.dispose()
})

describe('admission', () => {
  it('makes the configured e-mail the first owner', async () => {
    const me = (await json(await worker.request('/api/v1/me', { cookie: ownerCookie }))) as {
      role: string
    }
    expect(me.role).toBe('owner')
  })

  it('refuses an uninvited e-mail and keeps no record of it', async () => {
    await expect(worker.signIn('stranger@studio.test')).rejects.toThrow(/403.*not_invited/)
    const members = (await json(
      await worker.request('/api/v1/members', { cookie: ownerCookie }),
    )) as {
      items: Array<{ email: string }>
    }
    expect(members.items.map((member) => member.email)).not.toContain('stranger@studio.test')
  })

  it('admits an invited e-mail with the invite role, and uses the invite up', async () => {
    const created = await invite('Ana@Studio.test')
    const cookie = await worker.signIn('ana@studio.test')
    const me = (await json(await worker.request('/api/v1/me', { cookie }))) as { role: string }
    expect(me.role).toBe('member')
    const token = created.link.split('/invite/')[1]!
    const greeting = (await json(await worker.request(`/api/v1/invites/by-token/${token}`))) as {
      state: string
    }
    expect(greeting.state).toBe('used')
  })
})

describe('sign in for development', () => {
  it('answers 404 on a host that is not loopback', async () => {
    const remote = await createRemoteRequest()
    expect(remote.status).toBe(404)
  })
})

const createRemoteRequest = async () => {
  const { createApp } = await import('../../../server/app')
  return createApp().request(
    'https://studio.example.com/api/v1/development/sign-in',
    {
      method: 'POST',
      body: JSON.stringify({ email: OWNER_EMAIL }),
      headers: { 'content-type': 'application/json' },
    },
    worker.env,
  )
}

describe('members', () => {
  it('refuses a signed-out caller with 401 signed_out', async () => {
    const response = await worker.request('/api/v1/members')
    expect(response.status).toBe(401)
    expect(await json(response)).toMatchObject({ code: 'signed_out' })
  })

  it('refuses a member team:write with 403 naming the scope', async () => {
    await invite('bo@studio.test')
    const cookie = await worker.signIn('bo@studio.test')
    const response = await worker.request('/api/v1/invites', {
      method: 'POST',
      cookie,
      body: JSON.stringify({ email: 'cy@studio.test', role: 'member' }),
    })
    expect(response.status).toBe(403)
    expect(await json(response)).toEqual({
      error: 'This needs team:write',
      code: 'scope_missing',
      scope: 'team:write',
    })
  })

  it('refuses to demote or remove the last owner', async () => {
    const ownerId = await memberId(OWNER_EMAIL)
    const demote = await worker.request(`/api/v1/members/${ownerId}`, {
      method: 'PATCH',
      cookie: ownerCookie,
      body: JSON.stringify({ role: 'member' }),
    })
    expect(demote.status).toBe(409)
    expect(await json(demote)).toMatchObject({ code: 'last_owner' })
    const remove = await worker.request(`/api/v1/members/${ownerId}`, {
      method: 'DELETE',
      cookie: ownerCookie,
    })
    expect(remove.status).toBe(409)
  })

  it('signs a removed member out everywhere and refuses them until invited again', async () => {
    await invite('di@studio.test')
    const cookie = await worker.signIn('di@studio.test')
    const id = await memberId('di@studio.test')
    const removed = await worker.request(`/api/v1/members/${id}`, {
      method: 'DELETE',
      cookie: ownerCookie,
    })
    expect(removed.status).toBe(204)
    expect((await worker.request('/api/v1/me', { cookie })).status).toBe(401)
    await expect(worker.signIn('di@studio.test')).rejects.toThrow(/403/)
    await invite('di@studio.test', 'owner')
    const again = await worker.signIn('di@studio.test')
    const me = (await json(await worker.request('/api/v1/me', { cookie: again }))) as {
      role: string
    }
    expect(me.role).toBe('owner')
  })

  it('changes a role in place', async () => {
    const id = await memberId('bo@studio.test')
    const response = await worker.request(`/api/v1/members/${id}`, {
      method: 'PATCH',
      cookie: ownerCookie,
      body: JSON.stringify({ role: 'owner' }),
    })
    expect(await json(response)).toEqual({ role: 'owner' })
  })
})

describe('invites', () => {
  it('refuses to invite a member', async () => {
    const response = await worker.request('/api/v1/invites', {
      method: 'POST',
      cookie: ownerCookie,
      body: JSON.stringify({ email: 'ana@studio.test', role: 'member' }),
    })
    expect(response.status).toBe(409)
    expect(await json(response)).toMatchObject({ code: 'already_member' })
  })

  it('replaces an open invite for the same e-mail', async () => {
    const first = await invite('ed@studio.test')
    const second = await invite('ed@studio.test')
    const open = (await json(await worker.request('/api/v1/invites', { cookie: ownerCookie }))) as {
      items: Array<{ id: string; email: string }>
    }
    const forEd = open.items
      .filter((item) => item.email === 'ed@studio.test')
      .map((item) => item.id)
    expect(forEd).toEqual([second.invite.id])
    const token = first.link.split('/invite/')[1]!
    expect(await json(await worker.request(`/api/v1/invites/by-token/${token}`))).toMatchObject({
      state: 'revoked',
    })
  })

  it('links to the studio origin and greets with the inviter', async () => {
    const created = await invite('fi@studio.test')
    expect(created.link).toMatch(/^http:\/\/localhost:5400\/invite\/[\w-]{43}$/)
    const token = created.link.split('/invite/')[1]!
    expect(await json(await worker.request(`/api/v1/invites/by-token/${token}`))).toEqual({
      email: 'fi@studio.test',
      invitedBy: 'owner',
      state: 'open',
    })
  })

  it('revokes an open invite once', async () => {
    const created = await invite('gu@studio.test')
    const path = `/api/v1/invites/${created.invite.id}`
    expect((await worker.request(path, { method: 'DELETE', cookie: ownerCookie })).status).toBe(204)
    expect((await worker.request(path, { method: 'DELETE', cookie: ownerCookie })).status).toBe(404)
    await expect(worker.signIn('gu@studio.test')).rejects.toThrow(/403/)
  })

  it('refuses a malformed invite with 400 bad_request', async () => {
    const response = await worker.request('/api/v1/invites', {
      method: 'POST',
      cookie: ownerCookie,
      body: JSON.stringify({ email: 'not an e-mail', role: 'member' }),
    })
    expect(response.status).toBe(400)
    expect(await json(response)).toMatchObject({ code: 'bad_request' })
  })

  it('answers 404 for an unknown token', async () => {
    expect((await worker.request('/api/v1/invites/by-token/nothing')).status).toBe(404)
  })
})
