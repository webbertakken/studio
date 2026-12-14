// Sign in for development (architecture.md, Sign in for development): under `vite dev` only, on a
// loopback host only, through the same admission as Google. A build swaps this module for nothing
// (build/developmentSignInPlugin.ts) and CI scans the build for it.
import { APIError, betterAuth } from 'better-auth'
import { testUtils } from 'better-auth/plugins'
import { Hono } from 'hono'
import { z } from 'zod'
import { normaliseEmail } from '../../modules/team/server/admission'
import { telemetry } from '../../shared/telemetry'
import type { StudioEnv } from '../env'
import { refuse } from '../errors'
import { authOptions } from './authServer'

export const DEVELOPMENT_SIGN_IN_PATH = '/development/sign-in'

const LOOPBACK_HOSTS: ReadonlySet<string> = new Set(['localhost', '127.0.0.1', '[::1]'])

const signInRequest = z.object({ email: z.email() })

const createDevelopmentAuth = (env: StudioEnv) =>
  betterAuth({ ...authOptions(env), plugins: [testUtils()] })

const instances = new WeakMap<StudioEnv, ReturnType<typeof createDevelopmentAuth>>()

const developmentAuth = (env: StudioEnv) => {
  const known = instances.get(env)
  if (known) return known
  const created = createDevelopmentAuth(env)
  instances.set(env, created)
  return created
}

/**
 * The id of the person `email` names, created on their first sign-in. Sign-ins made at once (an end-to-end run's
 * widths) race to create them; one that loses the race reads back the person the winner made.
 */
const userIdOf = async (
  context: Awaited<ReturnType<typeof createDevelopmentAuth>['$context']>,
  email: string,
): Promise<string> => {
  const existing = await context.internalAdapter.findUserByEmail(email)
  if (existing) return existing.user.id
  try {
    const created = await context.internalAdapter.createUser(
      { email, name: email.split('@')[0] ?? email, emailVerified: true },
      { method: 'development' },
    )
    return created.id
  } catch (error) {
    const raced = await context.internalAdapter.findUserByEmail(email)
    if (!raced) throw error
    telemetry.trace('development', 'first sign-in raced; the person another made is used', {
      domain: email.split('@')[1],
    })
    return raced.user.id
  }
}

const signIn = async (env: StudioEnv, email: string) => {
  const context = await developmentAuth(env).$context
  const userId = await userIdOf(context, email)
  const { cookies } = await context.test.login({ userId })
  return cookies
}

export const developmentSignIn = new Hono<{ Bindings: StudioEnv }>().post(
  DEVELOPMENT_SIGN_IN_PATH,
  async (context) => {
    if (!LOOPBACK_HOSTS.has(new URL(context.req.url).hostname)) {
      return refuse(404, 'not_found', 'No such route')
    }
    const parsed = signInRequest.safeParse(await context.req.json().catch(() => undefined))
    if (!parsed.success) return refuse(400, 'bad_request', 'Give an e-mail address')
    const email = normaliseEmail(parsed.data.email)
    try {
      for (const cookie of await signIn(context.env, email)) {
        context.header(
          'Set-Cookie',
          `${cookie.name}=${cookie.value}; Path=${cookie.path}; HttpOnly; SameSite=${cookie.sameSite}`,
          {
            append: true,
          },
        )
      }
    } catch (error) {
      if (error instanceof APIError)
        return refuse(403, 'not_invited', 'This e-mail is not invited to this studio')
      throw error
    }
    telemetry.trace('development', 'signed in for development', { domain: email.split('@')[1] })
    return context.json({ signedIn: true })
  },
)
