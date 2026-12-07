// The Worker's bindings and settings (architecture.md, Environment).

export type StudioEnv = {
  readonly STUDIO_DB: D1Database
  readonly STUDIO_ASSETS: R2Bucket
  readonly WORKER_CONNECTIONS: DurableObjectNamespace
  readonly ASSETS: Fetcher
  readonly MODE?: string | undefined
  readonly STUDIO_ORIGIN?: string | undefined
  readonly STUDIO_OWNER_EMAIL?: string | undefined
  readonly BETTER_AUTH_SECRET?: string | undefined
  readonly GOOGLE_CLIENT_ID?: string | undefined
  readonly GOOGLE_CLIENT_SECRET?: string | undefined
}

export const isDevelopment = (env: Pick<StudioEnv, 'MODE'>): boolean => env.MODE === 'development'
