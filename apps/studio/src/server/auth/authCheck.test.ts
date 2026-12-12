import { Hono } from 'hono'
import { describe, expect, it } from 'vitest'
import { aPlayerUid } from '../../shared/kernel/testing'
import { authCheck } from './authCheck'
import type { StudioAuthContext } from './types'

const appFor = (role: 'owner' | 'member', kind: 'person' | 'agent') =>
  new Hono<StudioAuthContext>()
    .use('*', async (c, next) => {
      c.set('uid', aPlayerUid('ana'))
      c.set('role', role)
      c.set('actor', { kind, uid: aPlayerUid('ana'), label: 'Ana', tokenId: null })
      await next()
    })
    .get('/auth/check', authCheck)

describe('authCheck', () => {
  it("answers the caller's uid and role", async () => {
    const response = await appFor('member', 'person').request('/auth/check')

    expect(await response.json()).toMatchObject({ ok: true, uid: 'ana', role: 'member' })
  })

  it('says whether the owner acts in person', async () => {
    const agent = await (await appFor('owner', 'agent').request('/auth/check')).json()

    expect(agent).toMatchObject({ ownerInPerson: false })
  })
})
