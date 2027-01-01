// Rules: architecture.md (What the sign-in door answers; What a stranger may write; Sign-in link by e-mail).
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import {
  OWNER_EMAIL,
  type StudioWorker,
  startStudioWorker,
  TEST_ORIGIN,
} from '../../test/worker/studioWorker'
import { AUTH_BODY_MOST } from './authDoor'
import { authServer } from './authServer'

const SOCIAL = '/api/auth/sign-in/social'
const LINK = '/api/auth/sign-in/magic-link'
const GOOGLE = { provider: 'google', callbackURL: '/', errorCallbackURL: '/sign-in' }
const STRANGER = 'nobody@elsewhere.test'
const LONG = 'x'.repeat(AUTH_BODY_MOST)

const send = vi.fn(async () => ({ messageId: 'm' }))

let studio: StudioWorker

beforeAll(async () => {
  studio = await startStudioWorker({
    SIGN_IN_EMAIL: { send } as unknown as SendEmail,
    GOOGLE_CLIENT_ID: 'made-up.apps.googleusercontent.com',
    GOOGLE_CLIENT_SECRET: 'made-up',
  })
})
afterAll(() => studio.dispose())

beforeEach(async () => {
  send.mockClear()
  await studio.env.STUDIO_DB.batch([
    studio.env.STUDIO_DB.prepare('DELETE FROM verification'),
    studio.env.STUDIO_DB.prepare('DELETE FROM signInLinkMail'),
  ])
})
afterEach(() => vi.unstubAllGlobals())

let visitors = 0
/** An address nobody asked from yet, so one test's requests never count against another's. */
const newVisitor = () => `2001:db8:0:${(visitors += 1).toString(16)}::1`

const post = (path: string, body: unknown, from = newVisitor()) =>
  studio.request(path, {
    method: 'POST',
    body: JSON.stringify(body),
    headers: { 'cf-connecting-ip': from },
  })

const stored = async (): Promise<number> =>
  (await studio.env.STUDIO_DB.prepare('SELECT COUNT(*) AS n FROM verification').first<number>(
    'n',
  )) ?? -1

describe('a sign-in that is only begun', () => {
  it('by Google keeps its state with the visitor, and nothing in the database', async () => {
    const begun = await post(SOCIAL, GOOGLE)
    expect(begun.status).toBe(200)
    expect((await begun.json<{ url: string }>()).url).toMatch(/^https:\/\/accounts\.google\.com\//)
    expect(begun.headers.get('set-cookie')).toContain('oauth_state=')
    expect(await stored()).toBe(0)
  })

  it.each([
    ['more data to carry along', { ...GOOGLE, additionalData: { note: 'x' } }],
    ['an address of its own to come back to', { ...GOOGLE, callbackURL: '/elsewhere' }],
    ['an address of its own for a refusal', { ...GOOGLE, errorCallbackURL: '/elsewhere' }],
    ['a token instead of the way through Google', { ...GOOGLE, idToken: { token: 'x' } }],
    ['another provider', { ...GOOGLE, provider: 'github' }],
  ])('by Google is refused with %s', async (_, body) => {
    expect((await post(SOCIAL, body)).status).toBe(400)
    expect(await stored()).toBe(0)
  })

  it('by a link stores nothing for an e-mail that may not sign in, and mails nothing', async () => {
    expect((await post(LINK, { email: STRANGER, callbackURL: '/' })).status).toBe(200)
    expect(await stored()).toBe(0)
    expect(send).not.toHaveBeenCalled()
  })

  it('by a link answers the same whether or not the e-mail may sign in', async () => {
    const read = async (response: Response) => ({
      status: response.status,
      body: await response.text(),
      headers: Object.fromEntries(response.headers),
    })
    const stranger = await read(await post(LINK, { email: STRANGER, callbackURL: '/' }))
    const owner = await read(await post(LINK, { email: OWNER_EMAIL, callbackURL: '/' }))
    expect(owner).toEqual(stranger)
    expect(send).toHaveBeenCalledTimes(1)
    expect(await stored()).toBe(1)
  })

  it('by a link answers before the mail is out, so the wait tells nobody who may sign in', async () => {
    let mailed = false
    const mail = Promise.withResolvers<{ messageId: string }>()
    send.mockImplementationOnce(() => mail.promise)
    const later: Promise<unknown>[] = []
    const answered = await studio.requestWith((work) =>
      later.push(work.then(() => (mailed = true))),
    )(LINK, { method: 'POST', body: JSON.stringify({ email: OWNER_EMAIL, callbackURL: '/' }) })
    expect(answered.status).toBe(200)
    expect(mailed).toBe(false)
    mail.resolve({ messageId: 'm' })
    await Promise.all(later)
    expect(mailed).toBe(true)
  })

  it('by a link takes no name from the visitor', async () => {
    expect((await post(LINK, { email: OWNER_EMAIL, name: 'Ana', callbackURL: '/' })).status).toBe(
      400,
    )
    expect(await stored()).toBe(0)
  })
})

describe('the size of a body', () => {
  it('is refused past its ceiling, by any way in', async () => {
    for (const [path, body] of [
      [SOCIAL, { ...GOOGLE, note: LONG }],
      [LINK, { email: STRANGER, note: LONG }],
      ['/api/auth/sign-out', { note: LONG }],
    ] as const)
      expect((await post(path, body)).status).toBe(413)
    expect(await stored()).toBe(0)
  })

  it('is counted as it comes when no Content-Length is given, and reading stops there', async () => {
    let pulled = 0
    const endless = new ReadableStream<Uint8Array>({
      pull: (controller) => {
        pulled += 1
        controller.enqueue(new Uint8Array(1024).fill(120))
      },
    })
    const answer = await studio.request(SOCIAL, {
      method: 'POST',
      body: endless,
      duplex: 'half',
      headers: { 'content-type': 'application/json', 'cf-connecting-ip': newVisitor() },
    } as RequestInit)
    expect(answer.status).toBe(413)
    expect(pulled).toBeLessThan(10)
  })
})

describe('the paths under /api/auth', () => {
  it('answer only what the studio uses, whatever better-auth offers', async () => {
    const used = new Set([
      'POST /sign-in/social',
      'POST /sign-in/magic-link',
      'POST /sign-out',
      'GET /callback/:id',
      'GET /magic-link/verify',
    ])
    const offered = Object.values(authServer(studio.env).api).flatMap((endpoint) => {
      const { path, options } = endpoint as { path?: string; options?: { method?: unknown } }
      const methods = [options?.method ?? 'GET'].flat().map(String)
      return path === undefined ? [] : methods.map((method) => `${method} ${path}`)
    })
    expect(offered.length).toBeGreaterThan(used.size)
    for (const one of new Set(offered)) {
      if (used.has(one)) continue
      const [method = '', path = ''] = one.split(' ')
      const answer = await studio.request(`/api/auth${path.replace(/:\w+/g, 'google')}`, {
        method,
        headers: { 'cf-connecting-ip': newVisitor() },
        ...(method === 'GET' ? {} : { body: '{}' }),
      })
      expect([one, answer.status]).toEqual([one, 404])
      expect(await answer.json()).toMatchObject({ code: 'not_found' })
    }
  })

  it.each(['/api/auth/sign-in/social/', '/api/auth//sign-in/social', '/api/auth/sign-in%2Fsocial'])(
    'refuses %s, a used path written another way',
    async (path) => {
      expect((await post(path, GOOGLE)).status).toBe(404)
    },
  )

  it('are not opened by HEAD, which the server hands on as a GET', async () => {
    const cookie = await studio.signIn(OWNER_EMAIL)
    for (const path of ['/api/auth/sign-out', '/api/auth/magic-link/verify?token=x'])
      expect((await studio.request(path, { method: 'HEAD', cookie })).status).toBe(404)
    expect((await studio.request('/api/v1/me', { cookie })).status).toBe(200)
  })

  it('take a body as JSON alone, which no form of another site can send', async () => {
    const answer = await studio.request(SOCIAL, {
      method: 'POST',
      body: new URLSearchParams({ provider: 'google' }),
      headers: { 'cf-connecting-ip': newVisitor() },
    })
    expect(answer.status).toBe(415)
  })
})

describe('the limit by network', () => {
  const statuses = async (from: (index: number) => string) => {
    const answers = await Promise.all(
      Array.from({ length: 30 }, (_, index) => post(SOCIAL, GOOGLE, from(index))),
    )
    return new Set(answers.map((answer) => answer.status))
  }

  it('stops a network that keeps asking, and no other', async () => {
    expect(await statuses(() => '192.0.2.1')).toEqual(new Set([200, 429]))
    expect((await post(SOCIAL, GOOGLE, '192.0.2.2')).status).toBe(200)
  })

  it('counts an IPv6 visitor by the /64, not by the address', async () => {
    expect(await statuses((index) => `2001:db8:ffff:1::${index.toString(16)}`)).toEqual(
      new Set([200, 429]),
    )
    expect((await post(SOCIAL, GOOGLE, '2001:db8:ffff:2::1')).status).toBe(200)
  })
})

describe('what better-auth may store for a sign-in', () => {
  it('is small, even when it is asked past the door', async () => {
    const request = new Request(`${TEST_ORIGIN}${LINK}`, {
      method: 'POST',
      body: JSON.stringify({ email: OWNER_EMAIL, name: LONG }),
      headers: { 'content-type': 'application/json', origin: TEST_ORIGIN },
    })
    expect((await authServer(studio.env).handler(request)).ok).toBe(false)
    expect(await stored()).toBe(0)
  })
})

describe('signing in by Google', () => {
  const encoded = (value: unknown) => btoa(JSON.stringify(value)).replaceAll('=', '')

  /** Google's own part, played: its token for `email` in exchange for the code. */
  const googleKnows = (email: string) => {
    const now = Math.floor(Date.now() / 1000)
    const profile = { sub: `g-${email}`, email, email_verified: true, name: 'Ana', iat: now }
    const idToken = [
      encoded({ alg: 'RS256' }),
      encoded({
        ...profile,
        iss: 'https://accounts.google.com',
        aud: 'made-up.apps.googleusercontent.com',
        exp: now + 600,
      }),
      'signature',
    ].join('.')
    const real = globalThis.fetch
    vi.stubGlobal('fetch', async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = input instanceof Request ? input.url : String(input)
      return url.startsWith('https://oauth2.googleapis.com/token')
        ? Response.json({ access_token: 'a', id_token: idToken, token_type: 'Bearer' })
        : real(input, init)
    })
  }

  const cookiesOf = (response: Response) =>
    response.headers
      .getSetCookie()
      .map((cookie) => cookie.split(';')[0])
      .join('; ')

  const signInAs = async (email: string, { withCookie = true } = {}) => {
    googleKnows(email)
    const begun = await post(SOCIAL, GOOGLE)
    const state = new URL((await begun.json<{ url: string }>()).url).searchParams.get('state')
    return studio.request(
      `/api/auth/callback/google?${new URLSearchParams({ code: 'c', state: state ?? '' }).toString()}`,
      withCookie ? { cookie: cookiesOf(begun) } : {},
    )
  }

  const roleOf = async (response: Response) =>
    (
      await (
        await studio.request('/api/v1/me', { cookie: cookiesOf(response) })
      ).json<{ role: string }>()
    ).role

  it('lets the owner in, then someone invited, and nobody else', async () => {
    const owner = await signInAs(OWNER_EMAIL)
    expect(owner.headers.get('location')).toBe('/')
    expect(await roleOf(owner)).toBe('owner')

    await studio.request('/api/v1/invites', {
      method: 'POST',
      cookie: cookiesOf(owner),
      body: JSON.stringify({ email: 'ana@studio.test', role: 'member' }),
    })
    expect(await roleOf(await signInAs('ana@studio.test'))).toBe('member')

    const stranger = await signInAs(STRANGER)
    expect(stranger.headers.get('location')).toContain('/sign-in?error=NOT_INVITED')
  })

  it('knows who comes back, and signs out a session that had its time', async () => {
    const idOf = async (response: Response) =>
      (
        await (
          await studio.request('/api/v1/me', { cookie: cookiesOf(response) })
        ).json<{ id?: string }>()
      ).id
    const first = await signInAs(OWNER_EMAIL)
    const again = await signInAs(OWNER_EMAIL)
    expect(again.headers.get('location')).toBe('/')
    expect(await idOf(first)).toBeTruthy()
    expect(await idOf(again)).toBe(await idOf(first))

    await studio.env.STUDIO_DB.prepare('UPDATE session SET expiresAt = 1').run()
    expect(await idOf(again)).toBeUndefined()
  })

  it('refuses an answer from Google in a browser that did not begin', async () => {
    const answer = await signInAs(OWNER_EMAIL, { withCookie: false })
    expect(answer.headers.get('location')).toContain('/sign-in?error=')
    expect(answer.headers.getSetCookie().join()).not.toContain('session_token=ey')
  })
})
