/**
 * Token helpers for the auto-register-with-approval pipeline.
 *
 * - Registration secret: worker generates 256 random bits on first
 *   launch, keeps it locally, sends only its SHA-256 hash with the
 *   `register-request` POST.  Presented as a Bearer token when polling
 *   `register-requests/:id` for the operator's decision.
 * - Worker auth token: per-worker secret derived from the registration
 *   secret and the worker id when the worker polls its approved request;
 *   stored hashed in D1 and presented as `Authorization: Bearer <token>`
 *   on every authenticated request afterwards.
 */

import { eq } from 'drizzle-orm'
import type { Context, MiddlewareHandler } from 'hono'
import { studioWorkers, workerRegistrationRequests } from '../../../server/db/graphicsSchema'
import { isTransientD1Error } from '../../../server/db/withD1Retry'
import { hexOf, randomHex } from '../../../shared/kernel'
import { sha256Hex, Text } from '../../../shared/kernel'
import { telemetry } from '../../../shared/telemetry'
import { lendingPassOf } from './lending/lendingPass'
import type { RegistrationPollApp, WorkerApp } from './types'

/** A worker token's random bytes: 256 bits. */
const WORKER_TOKEN_BYTES = 32

/** A token as it is stored: its SHA-256, hex. */
export const hashToken = (token: string): Promise<string> => sha256Hex(token)

/** A fresh 256-bit random token, hex. */
export const mintToken = (): string => randomHex(WORKER_TOKEN_BYTES)

/**
 * The auth token of an approved worker: HMAC-SHA-256 of its id keyed by its registration secret.
 * Deterministic, so every poll of the approved request hands out the same token and a repeat poll
 * never invalidates one the worker already holds. Only the holder of the raw secret (never stored
 * server-side) can obtain it.
 */
export async function deriveWorkerAuthToken(
  registrationSecret: string,
  workerId: string,
): Promise<string> {
  const encoder = new TextEncoder()
  const key = await crypto.subtle.importKey(
    'raw',
    encoder.encode(registrationSecret),
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign'],
  )
  const mac = await crypto.subtle.sign(
    'HMAC',
    key,
    encoder.encode(`studio-worker-auth-token:${workerId}`),
  )
  return hexOf(mac)
}

/** Constant-time string compare (best-effort in the JS runtime). */
export function constantTimeEqual(a: string, b: string): boolean {
  if (a.length !== b.length) return false
  let diff = 0
  for (let i = 0; i < a.length; i++) {
    diff |= a.charCodeAt(i) ^ b.charCodeAt(i)
  }
  return diff === 0
}

/** Seconds a rejected worker should wait before retrying its request. */
export const STUDIO_UNAVAILABLE_RETRY_AFTER_SECONDS = 5

/** The retryable answer to a D1 blip: 503 with an explicit cooldown. */
function unavailable(c: Context): Response {
  return c.json({ error: 'studio temporarily unavailable' }, 503, {
    'Retry-After': String(STUDIO_UNAVAILABLE_RETRY_AFTER_SECONDS),
  })
}

function extractBearer(c: Context): string | null {
  const header = Text.nonEmpty(c.req.header('authorization')) ?? c.req.header('Authorization')
  if (!header) return null
  const match = /^Bearer\s+(.+)$/i.exec(header)
  return match?.[1]?.trim() ?? null
}

/**
 * Reject `GET /workers/register-requests/:id` calls whose Bearer
 * doesn't match the stored `registrationSecretHash` for that row.
 * Sets `pendingRequest` on the context for the handler to use.
 */
export const requireRegistrationSecret: MiddlewareHandler<RegistrationPollApp> = async (
  c,
  next,
) => {
  const id = c.req.param('id')
  if (!id) return c.json({ error: 'missing request id' }, 400)

  const provided = extractBearer(c)
  if (!provided) return c.json({ error: 'missing bearer token' }, 401)

  const database = c.get('database')
  let row
  try {
    row = await database
      .select()
      .from(workerRegistrationRequests)
      .where(eq(workerRegistrationRequests.id, id))
      .get()
  } catch (error) {
    if (isTransientD1Error(error)) {
      telemetry.degraded('workerAuth', 'Registration lookup failed after retries — answering 503', {
        error,
      })
      return unavailable(c)
    }
    throw error
  }

  if (!row) return c.json({ error: 'request not found' }, 404)

  const providedHash = await hashToken(provided)
  if (!constantTimeEqual(providedHash, row.registrationSecretHash)) {
    return c.json({ error: 'invalid registration secret' }, 401)
  }

  c.set('pendingRequest', row)
  c.set('registrationSecret', provided)
  await next()
  return undefined
}

/**
 * Reject requests whose Bearer is not what this worker shows, as `expected` makes it of the hash the
 * studio keeps of its token. Sets `workerId` on the context.
 */
const requireOfWorker =
  (
    whatItIs: string,
    isShown: (provided: string, authTokenHash: string) => Promise<boolean>,
  ): MiddlewareHandler<WorkerApp> =>
  async (c, next) => {
    const id = c.req.param('id')
    if (!id) return c.json({ error: 'missing worker id' }, 400)

    const provided = extractBearer(c)
    if (!provided) return c.json({ error: 'missing bearer token' }, 401)

    const database = c.get('database')
    let row
    try {
      row = await database
        .select({ id: studioWorkers.id, authTokenHash: studioWorkers.authTokenHash })
        .from(studioWorkers)
        .where(eq(studioWorkers.id, id))
        .get()
    } catch (error) {
      // Retries live in the binding; a failure here is a real D1 blip that
      // outlived them. Answer with a retryable 503 (never a 500 crash) and log
      // it as a degraded run — Sentry Logs, not an Issue (STUDIO-WORKER-A).
      if (isTransientD1Error(error)) {
        telemetry.degraded('workerAuth', 'Worker lookup failed after retries — answering 503', {
          error,
        })
        return unavailable(c)
      }
      throw error
    }

    if (!row) return c.json({ error: 'worker not found' }, 404)

    if (!(await isShown(provided, row.authTokenHash))) {
      return c.json({ error: `invalid ${whatItIs}` }, 401)
    }

    c.set('workerId', row.id)
    await next()
    return undefined
  }

/** Requests with the worker's own token. */
export const requireWorkerToken = requireOfWorker('worker token', async (provided, authTokenHash) =>
  constantTimeEqual(await hashToken(provided), authTokenHash),
)

/** Requests with the worker's lending pass, which opens the road and nothing else (worker-pool.md, Lending). */
export const requireLendingPass = requireOfWorker('lending pass', async (provided, authTokenHash) =>
  constantTimeEqual(provided, await lendingPassOf(authTokenHash)),
)
