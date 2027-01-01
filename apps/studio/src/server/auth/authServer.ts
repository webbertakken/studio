// better-auth on D1 with Google and a sign-in link by e-mail (architecture.md, Auth). Admission runs in the database
// hooks, so no path into a session skips it: Google's callback, the link and the development sign-in alike. Requests
// reach it through the door alone (authDoor.ts).
import { APIError, type BetterAuthOptions, betterAuth } from 'better-auth'
import { drizzleAdapter } from 'better-auth/adapters/drizzle'
import { magicLink } from 'better-auth/plugins/magic-link'
import { eq } from 'drizzle-orm'
import type { Admission } from '../../modules/team/server/admission'
import { admit, judgeAdmission } from '../../modules/team/server/team'
import { SIGN_IN_PAGE } from '../../shared/signIn'
import { telemetry } from '../../shared/telemetry'
import { database } from '../db/database'
import { type StudioEnv, isDevelopment } from '../env'
import { ownerProfileMapping } from './ownerSignInEmails'
import { account, session, user, verification } from './schema'
import { mailSignInLink, SIGN_IN_LINK_LIFETIME_S } from './signInLink'

/** Where better-auth answers; outside the public API, which it is not part of. */
export const AUTH_BASE_PATH = '/api/auth'

/** The code a refused sign-in carries back to the sign-in page (architecture.md, Admission). */
export const NOT_INVITED = 'NOT_INVITED'

const DEVELOPMENT_SECRET = 'studio-development-secret-of-at-least-32-characters'

/** The shortest secret taken: 32 random bytes. */
export const AUTH_SECRET_MIN_LENGTH = 32

/** Raised when the studio cannot run auth at all; the caller middleware answers 503. */
export class AuthNotConfigured extends Error {
  constructor(missing: string) {
    super(`${missing} is not configured`)
    this.name = 'AuthNotConfigured'
  }
}

/** The largest value a sign-in under way may keep in the database, in characters: a link's is an e-mail and a word. */
const SIGN_IN_VALUE_MOST = 1024

const WITHOUT_PROVIDER_TOKENS = {
  idToken: null,
  accessToken: null,
  refreshToken: null,
  accessTokenExpiresAt: null,
  refreshTokenExpiresAt: null,
} as const

/** The studio's secret: better-auth's, and the root of every key the studio derives from it. */
export const authSecret = (env: StudioEnv): string => {
  if (env.BETTER_AUTH_SECRET && env.BETTER_AUTH_SECRET.length >= AUTH_SECRET_MIN_LENGTH) {
    return env.BETTER_AUTH_SECRET
  }
  if (isDevelopment(env)) return DEVELOPMENT_SECRET
  throw new AuthNotConfigured('BETTER_AUTH_SECRET')
}

const authOrigin = (env: StudioEnv): string => {
  if (env.STUDIO_ORIGIN) return env.STUDIO_ORIGIN
  throw new AuthNotConfigured('STUDIO_ORIGIN')
}

const refuseSignIn = (admission: Extract<Admission, { kind: 'refused' }>, email: string): never => {
  if (admission.reason === 'owner_not_configured') {
    telemetry.incident(
      'admission',
      'no owner yet and STUDIO_OWNER_EMAIL is not set; every sign-in is refused',
    )
  } else {
    telemetry.trace('admission', 'sign-in refused', {
      reason: admission.reason,
      domain: email.split('@')[1],
    })
  }
  throw new APIError('FORBIDDEN', {
    code: NOT_INVITED,
    message: 'This account is not invited to this studio',
  })
}

/** The options every auth instance shares; the development sign-in adds its test helpers to them. */
export const authOptions = (env: StudioEnv) => {
  const db = database(env.STUDIO_DB)
  return {
    appName: 'Studio',
    baseURL: isDevelopment(env)
      ? { allowedHosts: ['localhost:*', '127.0.0.1:*'], fallback: authOrigin(env) }
      : authOrigin(env),
    basePath: AUTH_BASE_PATH,
    secret: authSecret(env),
    trustedOrigins: [authOrigin(env)],
    database: drizzleAdapter(db, {
      provider: 'sqlite',
      schema: { user, session, account, verification },
    }),
    socialProviders:
      env.GOOGLE_CLIENT_ID && env.GOOGLE_CLIENT_SECRET
        ? {
            google: {
              clientId: env.GOOGLE_CLIENT_ID,
              clientSecret: env.GOOGLE_CLIENT_SECRET,
              mapProfileToUser: ownerProfileMapping(env),
            },
          }
        : {},
    plugins: env.SIGN_IN_EMAIL
      ? [
          magicLink({
            expiresIn: SIGN_IN_LINK_LIFETIME_S,
            storeToken: 'hashed',
            sendMagicLink: ({ email, url }) => mailSignInLink(env, { email, url }),
          }),
        ]
      : [],
    user: { additionalFields: { role: { type: 'string', required: false, input: false } } },
    // Google's answer is matched to the browser that began by a cookie that browser holds, never by a row here.
    account: { storeStateStrategy: 'cookie' },
    advanced: {
      ipAddress: { disableIpTracking: true },
      // A session comes with its user in one statement: each statement is a round trip to the database.
      database: { joins: true },
    },
    // Off, because it counts nothing without the visitor's address: the door counts by network (authDoor.ts), and
    // the links to one e-mail are counted in the database (linkAllowance.ts).
    rateLimit: { enabled: false },
    telemetry: { enabled: false },
    onAPIError: { errorURL: SIGN_IN_PAGE },
    databaseHooks: {
      user: {
        create: {
          // A stranger gets no user record: refused before it is written.
          before: async (candidate) => {
            const admission = await judgeAdmission(
              db,
              { email: candidate.email, emailVerified: candidate.emailVerified },
              env.STUDIO_OWNER_EMAIL,
              new Date(),
            )
            if (admission.kind === 'refused') refuseSignIn(admission, candidate.email)
            return { data: { ...candidate, role: null } }
          },
        },
      },
      session: {
        create: {
          // Every session passes admission; an invite is used here (architecture.md, Admission).
          before: async (candidate) => {
            const person = await db
              .select({ email: user.email, emailVerified: user.emailVerified })
              .from(user)
              .where(eq(user.id, candidate.userId))
              .get()
            if (!person)
              throw new APIError('FORBIDDEN', { code: NOT_INVITED, message: 'No such person' })
            const admission = await admit(
              db,
              { ...person, userId: candidate.userId },
              env.STUDIO_OWNER_EMAIL,
              new Date(),
            )
            if (admission.kind === 'refused') refuseSignIn(admission, person.email)
            return { data: { ...candidate, ipAddress: null, userAgent: null } }
          },
        },
      },
      verification: {
        create: {
          before: async ({ identifier, value }) => {
            if (identifier.length + value.length <= SIGN_IN_VALUE_MOST) return undefined
            telemetry.incident('auth', 'a sign-in wanted to keep more than it may; refused', {
              length: value.length,
            })
            return false
          },
        },
      },
      // Google is an identity, not an API grant: its tokens are never kept.
      account: {
        create: { before: async (row) => ({ data: { ...row, ...WITHOUT_PROVIDER_TOKENS } }) },
        update: { before: async (row) => ({ data: { ...row, ...WITHOUT_PROVIDER_TOKENS } }) },
      },
    },
  } satisfies BetterAuthOptions
}

const createAuthServer = (env: StudioEnv) => betterAuth(authOptions(env))

export type AuthServer = ReturnType<typeof createAuthServer>

const servers = new WeakMap<StudioEnv, AuthServer>()

/** The environment's auth server, built once per isolate. */
export const authServer = (env: StudioEnv): AuthServer => {
  const known = servers.get(env)
  if (known) return known
  const created = createAuthServer(env)
  servers.set(env, created)
  return created
}
