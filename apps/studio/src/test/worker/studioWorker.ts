// A real D1 (workerd through wrangler's platform proxy) under the Hono app, for route tests.
import { readdir, readFile } from 'node:fs/promises'
import { resolve } from 'node:path'
import { getPlatformProxy } from 'wrangler'
import { createApp } from '../../server/app'
import type { StudioEnv } from '../../server/env'

const appRoot = resolve(import.meta.dirname, '../../..')

export const TEST_ORIGIN = 'http://localhost:5400'
export const OWNER_EMAIL = 'owner@studio.test'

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

export type StudioWorker = Awaited<ReturnType<typeof startStudioWorker>>

export const startStudioWorker = async (overrides: Partial<StudioEnv> = {}) => {
  const proxy = await getPlatformProxy<StudioEnv>({
    configPath: resolve(appRoot, 'wrangler.jsonc'),
    persist: false,
    remoteBindings: false,
  })
  await applyMigrations(proxy.env.STUDIO_DB)
  const env: StudioEnv = {
    ...proxy.env,
    MODE: 'development',
    STUDIO_ORIGIN: TEST_ORIGIN,
    STUDIO_OWNER_EMAIL: OWNER_EMAIL,
    ...overrides,
  }
  const app = createApp()

  const request = (path: string, init: RequestInit & { cookie?: string } = {}) => {
    const headers = new Headers(init.headers)
    if (init.cookie) headers.set('cookie', init.cookie)
    // A form sets its own multipart type and boundary; a text body is JSON.
    if (typeof init.body === 'string') headers.set('content-type', 'application/json')
    return app.request(`${TEST_ORIGIN}${path}`, { ...init, headers }, env)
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

  return { env, request, signIn, dispose: () => proxy.dispose() }
}
