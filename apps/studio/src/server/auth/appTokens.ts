// App tokens (connected-apps.md, Session handoff): a JWT the studio signs with Ed25519 for a
// connected app, acting for one member with the app's approved scopes, 15 minutes long. The key is
// derived from the studio's secret (HKDF), so every isolate signs alike and nothing is stored; its
// public half is served at /.well-known/jwks.json.
import { base64UrlOf, bytesFromBase64Url } from '../../shared/kernel'
import { type Scope, scopes } from '../../shared/scopes'

export const APP_TOKEN_LIFETIME_MS = 15 * 60 * 1000

/** PKCS#8 wraps a raw Ed25519 seed with this fixed prefix (RFC 8410). */
const PKCS8_ED25519_PREFIX = Uint8Array.from([
  0x30, 0x2e, 0x02, 0x01, 0x00, 0x30, 0x05, 0x06, 0x03, 0x2b, 0x65, 0x70, 0x04, 0x22, 0x04, 0x20,
])

type SigningKey = {
  readonly privateKey: CryptoKey
  readonly publicKey: CryptoKey
  readonly kid: string
}

const keys = new Map<string, Promise<SigningKey>>()

/** A key as a JWK (the Workers types also allow raw bytes, which `jwk` never answers). */
const jwkOf = async (key: CryptoKey): Promise<JsonWebKey> => {
  const exported = await crypto.subtle.exportKey('jwk', key)
  if (exported instanceof ArrayBuffer) throw new Error('a jwk export answered raw bytes')
  return exported
}

const deriveSigningKey = async (rootSecret: string): Promise<SigningKey> => {
  const root = await crypto.subtle.importKey(
    'raw',
    new TextEncoder().encode(rootSecret),
    'HKDF',
    false,
    ['deriveBits'],
  )
  const seed = new Uint8Array(
    await crypto.subtle.deriveBits(
      {
        name: 'HKDF',
        hash: 'SHA-256',
        salt: new Uint8Array(0),
        info: new TextEncoder().encode('studio:app-token-signing'),
      },
      root,
      256,
    ),
  )
  const pkcs8 = new Uint8Array(PKCS8_ED25519_PREFIX.length + seed.length)
  pkcs8.set(PKCS8_ED25519_PREFIX)
  pkcs8.set(seed, PKCS8_ED25519_PREFIX.length)
  const privateKey = await crypto.subtle.importKey('pkcs8', pkcs8, 'Ed25519', true, ['sign'])
  const { x } = await jwkOf(privateKey)
  if (x === undefined) throw new Error('the Ed25519 key has no public half')
  const publicKey = await crypto.subtle.importKey(
    'jwk',
    { kty: 'OKP', crv: 'Ed25519', x },
    'Ed25519',
    true,
    ['verify'],
  )
  const thumbprint = await crypto.subtle.digest(
    'SHA-256',
    new TextEncoder().encode(JSON.stringify({ crv: 'Ed25519', kty: 'OKP', x })),
  )
  return { privateKey, publicKey, kid: base64UrlOf(thumbprint).slice(0, 16) }
}

const signingKey = (rootSecret: string): Promise<SigningKey> => {
  const known = keys.get(rootSecret)
  if (known) return known
  const derived = deriveSigningKey(rootSecret)
  keys.set(rootSecret, derived)
  return derived
}

export type AppTokenIssuer = { readonly rootSecret: string; readonly issuer: string }

export type AppTokenClaims = {
  readonly appId: string
  readonly memberId: string
  readonly scopes: ReadonlyArray<Scope>
}

const encodeJson = (value: unknown): string =>
  base64UrlOf(new TextEncoder().encode(JSON.stringify(value)))

export const issueAppToken = async (
  issuer: AppTokenIssuer,
  claims: AppTokenClaims,
  now: Date,
): Promise<{ readonly token: string; readonly expiresAt: string }> => {
  const key = await signingKey(issuer.rootSecret)
  const issuedAt = Math.floor(now.getTime() / 1000)
  const expires = now.getTime() + APP_TOKEN_LIFETIME_MS
  const signingInput = `${encodeJson({ alg: 'EdDSA', typ: 'JWT', kid: key.kid })}.${encodeJson({
    iss: issuer.issuer,
    aud: claims.appId,
    sub: claims.memberId,
    scope: claims.scopes.join(' '),
    iat: issuedAt,
    exp: Math.floor(expires / 1000),
    jti: crypto.randomUUID(),
  })}`
  const signature = await crypto.subtle.sign(
    'Ed25519',
    key.privateKey,
    new TextEncoder().encode(signingInput),
  )
  return {
    token: `${signingInput}.${base64UrlOf(signature)}`,
    expiresAt: new Date(expires).toISOString(),
  }
}

const decodeJson = (segment: string): unknown => {
  const bytes = bytesFromBase64Url(segment)
  if (bytes === null) return null
  try {
    return JSON.parse(new TextDecoder().decode(bytes))
  } catch {
    return null
  }
}

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null

const isScope = (value: string): value is Scope => scopes.some((scope) => scope === value)

/** The claims of a token this studio signed and that is still valid, else null. */
export const verifyAppToken = async (
  issuer: AppTokenIssuer,
  token: string,
  now: Date,
): Promise<AppTokenClaims | null> => {
  const [header, payload, signature] = token.split('.')
  if (header === undefined || payload === undefined || signature === undefined) return null
  const signatureBytes = bytesFromBase64Url(signature)
  if (signatureBytes === null) return null
  const key = await signingKey(issuer.rootSecret)
  const headerJson = decodeJson(header)
  if (!isRecord(headerJson) || headerJson['alg'] !== 'EdDSA' || headerJson['kid'] !== key.kid)
    return null
  const valid = await crypto.subtle.verify(
    'Ed25519',
    key.publicKey,
    signatureBytes,
    new TextEncoder().encode(`${header}.${payload}`),
  )
  if (!valid) return null
  const claims = decodeJson(payload)
  if (!isRecord(claims)) return null
  const { iss, aud, sub, scope, exp } = claims
  if (iss !== issuer.issuer || typeof aud !== 'string' || typeof sub !== 'string') return null
  if (typeof exp !== 'number' || exp * 1000 <= now.getTime()) return null
  if (typeof scope !== 'string') return null
  const granted = scope.split(' ').filter((each) => each !== '')
  if (!granted.every(isScope)) return null
  return { appId: aud, memberId: sub, scopes: granted.filter(isScope) }
}

/** Whether a bearer token has a JWT's shape (an app token), as opposed to an agent token. */
export const looksLikeAppToken = (token: string): boolean =>
  /^eyJ[\w-]*\.[\w-]+\.[\w-]+$/.test(token)

/** One public signing key as the JWKS lists it. */
export type PublicJwk = {
  readonly kty: 'OKP'
  readonly crv: 'Ed25519'
  readonly x: string
  readonly kid: string
  readonly alg: 'EdDSA'
  readonly use: 'sig'
}

/** The studio's JWKS: the public key apps verify tokens with. */
export const publicJwks = async (
  rootSecret: string,
): Promise<{ readonly keys: ReadonlyArray<PublicJwk> }> => {
  const key = await signingKey(rootSecret)
  const { x } = await jwkOf(key.publicKey)
  if (x === undefined) throw new Error('the Ed25519 key has no public half')
  return { keys: [{ kty: 'OKP', crv: 'Ed25519', x, kid: key.kid, alg: 'EdDSA', use: 'sig' }] }
}
