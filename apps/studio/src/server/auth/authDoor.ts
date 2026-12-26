// The door to better-auth, the one part of the studio every stranger reaches (architecture.md, What the sign-in door
// answers). Only what the studio's own pages send passes: a path, a body of a few fields and a pace that are named
// here. Everything else is refused before better-auth reads it, so a version that adds a path opens nothing.
import type { Context } from 'hono'
import { z } from 'zod'
import { normaliseEmail } from '../../modules/team/server/admission'
import { judgeAdmission } from '../../modules/team/server/team'
import { boundedBytes, Json } from '../../shared/kernel'
import { SIGN_IN_PAGE, SIGNED_IN_PAGE } from '../../shared/signIn'
import { telemetry } from '../../shared/telemetry'
import { database } from '../db/database'
import type { StudioEnv } from '../env'
import { refuse } from '../errors'
import { withinNetworkRate } from '../network'
import { defer } from '../shared/defer'
import { AUTH_BASE_PATH, type AuthServer, authServer } from './authServer'
import { LinkAllowance } from './linkAllowance'

type DoorContext = Context<{ Bindings: StudioEnv }>

/** The largest body taken, in bytes: many times what a sign-in sends. */
export const AUTH_BODY_MOST = 4 * 1024

/** The longest e-mail address there is (RFC 5321). */
const EMAIL_LONGEST = 254

const wayBack = {
  callbackURL: z.literal(SIGNED_IN_PAGE).optional(),
  errorCallbackURL: z.literal(SIGN_IN_PAGE).optional(),
}

const googleBody = z.strictObject({ provider: z.literal('google'), ...wayBack })
const linkBody = z.strictObject({ email: z.email().max(EMAIL_LONGEST), ...wayBack })
const signOutBody = z.strictObject({})

/** The pages a browser is sent to on its way in: Google's answer and the link in a mail. */
const OPENED: ReadonlySet<string> = new Set(['/callback/google', '/magic-link/verify'])

const noSuchRoute = () => refuse(404, 'not_found', 'No such route')

/** The body as `shape` reads it, or a refusal: read no further than its ceiling, whatever its length claims to be. */
const readBody = async <Shape extends z.ZodType>(
  request: Request,
  shape: Shape,
): Promise<z.infer<Shape>> => {
  const type = request.headers.get('content-type')?.split(';')[0]?.trim().toLowerCase()
  if (request.body !== null && type !== 'application/json')
    return refuse(415, 'bad_request', 'Send JSON')
  const bytes = await boundedBytes(request, AUTH_BODY_MOST)
  if (bytes === null) return refuse(413, 'bad_request', 'That is more than a sign-in needs')
  const json = Json.parse(new TextDecoder().decode(bytes))
  const read = shape.safeParse(json.ok ? json.value : bytes.length === 0 ? {} : undefined)
  return read.success
    ? read.data
    : refuse(400, 'bad_request', 'That is not how the studio signs in')
}

/** The request as better-auth gets it: its headers, and of its body only what was read. */
const passedOn = (request: Request, body: unknown): Request => {
  const { origin, pathname } = new URL(request.url)
  const headers = new Headers(request.headers)
  for (const name of ['content-length', 'content-encoding', 'transfer-encoding'])
    headers.delete(name)
  headers.set('content-type', 'application/json')
  return new Request(`${origin}${pathname}`, {
    method: 'POST',
    headers,
    body: JSON.stringify(body),
  })
}

/** Has better-auth write the link down and mail it, when the e-mail's allowance has room. */
const mailLink = async (
  env: StudioEnv,
  server: AuthServer,
  request: Request,
  email: string,
): Promise<void> => {
  const domain = email.split('@')[1]
  const decision = await LinkAllowance.take(database(env.STUDIO_DB), email, new Date())
  if (decision === 'day') {
    telemetry.degraded('signInLink', 'no link sent: the e-mail had the most of a day', { domain })
    return
  }
  if (decision === 'minute') {
    telemetry.trace('signInLink', 'no link sent: the e-mail had the most of a minute', { domain })
    return
  }
  const answer = await server.handler(request)
  if (!answer.ok)
    telemetry.degraded('signInLink', 'better-auth made no link', { status: answer.status })
}

/**
 * Answers an ask for a link. Everybody waits for the same look at admission and hears the same; what differs, the
 * link and its mail, happens after the answer.
 */
const askForLink = async (context: DoorContext, server: AuthServer): Promise<Response> => {
  const { env } = context
  const request = context.req.raw
  const asked = await readBody(request, linkBody)
  const email = normaliseEmail(asked.email)
  const admission = await judgeAdmission(
    database(env.STUDIO_DB),
    { email, emailVerified: true },
    env.STUDIO_OWNER_EMAIL,
    new Date(),
  )
  if (admission.kind === 'refused')
    telemetry.trace('signInLink', 'no link sent: admission would refuse', {
      reason: admission.reason,
      domain: email.split('@')[1],
    })
  else
    defer(
      context,
      mailLink(env, server, passedOn(request, { ...asked, email }), email).catch((error: unknown) =>
        telemetry.incident('signInLink', 'a sign-in link failed', { error }),
      ),
    )
  return context.json({ status: true })
}

/** Answers a request under `/api/auth`, or refuses it. */
export const authDoor = async (context: DoorContext): Promise<Response> => {
  const { env } = context
  const request = context.req.raw
  const path = new URL(request.url).pathname.slice(AUTH_BASE_PATH.length)
  if (request.method === 'GET')
    return OPENED.has(path) ? authServer(env).handler(request) : noSuchRoute()

  if (request.method !== 'POST') return noSuchRoute()

  const post = async (answer: (server: AuthServer) => Promise<Response>): Promise<Response> => {
    if (!(await withinNetworkRate(env.AUTH_RATE_LIMIT, 'auth', request)))
      return refuse(429, 'unavailable', 'Too many tries from here; wait a minute')
    return answer(authServer(env))
  }
  if (path === '/sign-in/social')
    return post(async (server) =>
      server.handler(passedOn(request, await readBody(request, googleBody))),
    )
  if (path === '/sign-out')
    return post(async (server) =>
      server.handler(passedOn(request, await readBody(request, signOutBody))),
    )
  if (path === '/sign-in/magic-link' && env.SIGN_IN_EMAIL)
    return post((server) => askForLink(context, server))
  return noSuchRoute()
}
