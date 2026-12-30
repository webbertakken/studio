// A real D1 (workerd through Miniflare) under the Hono app, for route tests.

import { Miniflare } from 'miniflare'
import { readdir, readFile } from 'node:fs/promises'
import { resolve } from 'node:path'
import { worker } from '../../../cloudflare.config.ts'
import { createApp } from '../../server/app'
import type { StudioEnv } from '../../server/env'
import { asyncD1, D1_WORKER } from './asyncD1'
import { memoryD1 } from './memoryD1'
import { memoryR2 } from './memoryR2'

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

const migrations = async (): Promise<readonly string[]> => {
  const folder = resolve(appRoot, 'migrations')
  const files = (await readdir(folder)).filter((file) => file.endsWith('.sql')).toSorted()
  return Promise.all(files.map((file) => readFile(resolve(folder, file), 'utf8')))
}

const migrateD1 = async (db: D1Database) => {
  for (const file of await migrations()) {
    const statements = file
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

type Bindings = Pick<StudioEnv, 'STUDIO_DB' | 'STUDIO_ASSETS'> & Partial<StudioEnv>

export type StudioWorker = Awaited<ReturnType<typeof studioOn>>

/** The studio on a real D1 and R2. */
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
            modules: { 'index.js': { type: 'esm', contents: D1_WORKER } },
          },
        },
      },
    ],
  })
  const bindings = await runtime.getBindings<StudioEnv>()
  const db = asyncD1((body) => runtime.dispatchFetch(TEST_ORIGIN, { method: 'POST', body }))
  await migrateD1(db)
  return studioOn({ ...bindings, STUDIO_DB: db, ...overrides }, () => runtime.dispose())
}

/** The studio with its D1 and its bucket in the memory of the test: for tests that ask them hundreds of times. */
export const startMemoryStudio = async (overrides: Partial<StudioEnv> = {}) => {
  const db = memoryD1()
  for (const file of await migrations()) await db.exec(file)
  return studioOn({ STUDIO_DB: db, STUDIO_ASSETS: memoryR2(), ...overrides }, async () => undefined)
}

const studioOn = (bindings: Bindings, dispose: () => Promise<void>) => {
  const env = {
    MODE: 'development',
    STUDIO_ORIGIN: TEST_ORIGIN,
    STUDIO_OWNER_EMAIL: OWNER_EMAIL,
    ...bindings,
  } as StudioEnv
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

  return { env, request, requestWith, signIn, dispose }
}
