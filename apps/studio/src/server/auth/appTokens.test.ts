// Rules: connected-apps.md (Session handoff): EdDSA JWTs, audience the app, subject the member,
// the approved scopes, 15 minutes; verified against the studio's JWKS.
import { describe, expect, it } from 'vitest'
import { APP_TOKEN_LIFETIME_MS, issueAppToken, publicJwks, verifyAppToken } from './appTokens'

const ROOT = 'a-studio-secret-of-at-least-thirty-two-characters'
const ISSUER = 'https://studio.takken.io'
const NOW = new Date('2026-12-12T12:00:00.000Z')

const issued = () =>
  issueAppToken(
    { rootSecret: ROOT, issuer: ISSUER },
    { appId: 'minis', memberId: 'user-1', scopes: ['jobs:run', 'assets:read'] },
    NOW,
  )

describe('app tokens', () => {
  it('issues a token that verifies, with its claims and a 15 minute life', async () => {
    const { token, expiresAt } = await issued()
    expect(token.split('.')).toHaveLength(3)
    expect(expiresAt).toBe(new Date(NOW.getTime() + APP_TOKEN_LIFETIME_MS).toISOString())
    expect(APP_TOKEN_LIFETIME_MS).toBe(15 * 60 * 1000)
    expect(await verifyAppToken({ rootSecret: ROOT, issuer: ISSUER }, token, NOW)).toEqual({
      appId: 'minis',
      memberId: 'user-1',
      scopes: ['jobs:run', 'assets:read'],
    })
  })

  it('refuses an expired token, another studio\u2019s token and a tampered one', async () => {
    const { token } = await issued()
    const later = new Date(NOW.getTime() + APP_TOKEN_LIFETIME_MS + 1)
    expect(await verifyAppToken({ rootSecret: ROOT, issuer: ISSUER }, token, later)).toBeNull()
    expect(await verifyAppToken({ rootSecret: `${ROOT}!`, issuer: ISSUER }, token, NOW)).toBeNull()
    expect(
      await verifyAppToken({ rootSecret: ROOT, issuer: 'https://other.example' }, token, NOW),
    ).toBeNull()
    const [header, , signature] = token.split('.')
    const forged = btoa(JSON.stringify({ aud: 'minis', sub: 'owner', scope: 'team:write' }))
      .replaceAll('=', '')
      .replaceAll('+', '-')
      .replaceAll('/', '_')
    expect(
      await verifyAppToken(
        { rootSecret: ROOT, issuer: ISSUER },
        `${header}.${forged}.${signature}`,
        NOW,
      ),
    ).toBeNull()
    expect(await verifyAppToken({ rootSecret: ROOT, issuer: ISSUER }, 'not.a.jwt', NOW)).toBeNull()
  })

  it('publishes the public key an app verifies with, and never the private one', async () => {
    const { keys } = await publicJwks(ROOT)
    expect(keys).toHaveLength(1)
    expect(keys[0]).toMatchObject({ kty: 'OKP', crv: 'Ed25519', alg: 'EdDSA', use: 'sig' })
    expect(keys[0]).not.toHaveProperty('d')
    const { token } = await issued()
    const header = JSON.parse(atob(token.split('.')[0] ?? '')) as { kid: string; alg: string }
    expect(header).toEqual({ alg: 'EdDSA', typ: 'JWT', kid: keys[0]?.kid })
  })

  it('derives the same key from the same secret, so every isolate signs alike', async () => {
    expect(await publicJwks(ROOT)).toEqual(await publicJwks(ROOT))
    expect(await publicJwks(ROOT)).not.toEqual(await publicJwks(`${ROOT}!`))
  })
})
