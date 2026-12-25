// A real D1 (workerd through Miniflare) under the Hono app, for route tests.

import { Miniflare } from 'miniflare'
import { readdir, readFile } from 'node:fs/promises'
import { resolve } from 'node:path'
import { worker } from '../../../cloudflare.config.ts'
import { createApp } from '../../server/app'
import type { StudioEnv } from '../../server/env'

const appRoot = resolve(import.meta.dirname, '../../..')

export const TEST_ORIGIN = 'http://localhost:5400'
export const OWNER_EMAIL = 'owner@studio.test'

/** The deployed bindings Miniflare runs locally; the socket hub, Workers AI and mail are each test's own. */
const {
  STUDIO_DB,
  STUDIO_ASSETS,
  REGISTER_REQUEST_RATE_LIMIT,
  CLIENT_LOG_RATE_LIMIT,
  AUTH_RATE_LIMIT,
} = worker.env

const applyMigrations = async (db: D1Database) => {
  const folder = resolve(appRoot, 'migrations')
  const files = (await readdir(folder)).filter((file) => file.endsWith('.sql')).toSorted()
  for (const file of files) {
    const statements = (await readFile(resolve(folder, file), 'utf8'))
      .split('--> statement-breakpoint')
      .map((statement) => statement.trim())
      .filter(Boolean)
    await db.batch(statements.map((statement) => db.prepare(statement)))
  }
}

/** A request as a test sends it: signed in by `cookie`, and placed by `cf` as Cloudflare would. */
type StudioRequest = Omit<RequestInit, 'cf'> & {
  readonly cookie?: string
  readonly cf?: unknown
}

export type StudioWorker = Awaited<ReturnType<typeof startStudioWorker>>

export const startStudioWorker = async (overrides: Partial<StudioEnv> = {}) => {
  const runtime = new Miniflare({
    // Never announced to the machine's other dev servers: a test stands alone.
    enableDevRegistry: false,
    workers: [
      {
        config: {
          name: worker.name,
          compatibilityDate: worker.compatibilityDate,
          env: {
            STUDIO_DB,
            STUDIO_ASSETS,
            REGISTER_REQUEST_RATE_LIMIT,
            CLIENT_LOG_RATE_LIMIT,
            AUTH_RATE_LIMIT,
          },
          manifest: {
            mainModule: 'index.js',
            modules: { 'index.js': { type: 'esm', contents: 'export default {}' } },
          },
        },
      },
    ],
  })
  const bindings = await runtime.getBindings<StudioEnv>()
  await applyMigrations(bindings.STUDIO_DB)
  const env: StudioEnv = {
    ...bindings,
    MODE: 'development',
    STUDIO_ORIGIN: TEST_ORIGIN,
    STUDIO_OWNER_EMAIL: OWNER_EMAIL,
    ...overrides,
  }
  const app = createApp()

  /** Sends requests whose work after the answer goes to `waitUntil`. */
  const requestWith =
    (waitUntil: (work: Promise<unknown>) => void) =>
    async (path: string, { cookie, cf, ...init }: StudioRequest = {}): Promise<Response> => {
      const headers = new Headers(init.headers)
      if (cookie) headers.set('cookie', cookie)
      // A form sets its own multipart type and boundary; a text body is JSON.
      if (typeof init.body === 'string') headers.set('content-type', 'application/json')
      const context = { waitUntil, passThroughOnException: () => undefined, props: {} }
      const sent = new Request(`${TEST_ORIGIN}${path}`, { ...init, headers })
      return app.fetch(Object.assign(sent, { cf }), env, context)
    }

  /** Sends a request and answers once its work after the answer is done too. */
  const request = async (path: string, init: StudioRequest = {}): Promise<Response> => {
    const later: Promise<unknown>[] = []
    const response = await requestWith((work) => later.push(work))(path, init)
    await Promise.allSettled(later)
    return response
  }

  /** Signs in for development and answers the session cookie, or the refusal. */
  const signIn = async (email: string): Promise<string> => {
    const response = await request('/api/v1/development/sign-in', {
      method: 'POST',
      body: JSON.stringify({ email }),
    })
    if (response.status !== 200)
      throw new Error(`sign-in refused: ${response.status} ${await response.text()}`)
    const cookie = response.headers.get('set-cookie')?.split(';')[0]
    if (!cookie) throw new Error('sign-in set no cookie')
    return cookie
  }

  return { env, request, requestWith, signIn, dispose: () => runtime.dispose() }
}
