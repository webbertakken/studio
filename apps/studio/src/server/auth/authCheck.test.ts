import { Hono } from 'hono'
import { describe, expect, it } from 'vitest'
import { PLATFORM_OWNER_UID } from '../../shared/kernel'
import { aPlayerUid } from '../../shared/kernel/testing'
import { authCheck } from './authCheck'
import { creatorPermissions } from './permissionFixtures'
import type { StudioAuthContext } from './types'

describe('authCheck', () => {
  it("answers the caller's uid and permissions so the studio can filter its games", async () => {
    const permissions = creatorPermissions('bonaken')
    const app = new Hono<StudioAuthContext>()
      .use('*', async (c, next) => {
        c.set('uid', aPlayerUid('caller-uid'))
        c.set('permissions', permissions)
        c.set('actor', {
          kind: 'person',
          uid: aPlayerUid('caller-uid'),
          label: 'Caller',
          tokenId: null,
        })
        await next()
      })
      .get('/auth/check', authCheck)

    const response = await app.request('/auth/check')

    expect(response.status).toBe(200)
    expect(await response.json()).toEqual({
      ok: true,
      uid: aPlayerUid('caller-uid'),
      permissions,
      ownerInPerson: false,
    })
  })
})

describe('authCheck for the owner', () => {
  it("says the owner in person is one, and the owner's agent is not", async () => {
    const answer = async (actor: StudioAuthContext['Variables']['actor']) => {
      const app = new Hono<StudioAuthContext>()
        .use('*', async (c, next) => {
          c.set('uid', PLATFORM_OWNER_UID)
          c.set('permissions', [])
          c.set('actor', actor)
          await next()
        })
        .get('/auth/check', authCheck)
      return (await (await app.request('/auth/check')).json<{ ownerInPerson: boolean }>())
        .ownerInPerson
    }

    expect(
      await answer({ kind: 'person', uid: PLATFORM_OWNER_UID, label: 'W', tokenId: null }),
    ).toBe(true)
    expect(await answer({ kind: 'agent', uid: PLATFORM_OWNER_UID, label: 'a', tokenId: 't' })).toBe(
      false,
    )
  })
})
