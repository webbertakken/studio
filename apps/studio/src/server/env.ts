// The Worker's bindings and settings (architecture.md, Environment).

export type StudioEnv = {
  readonly STUDIO_DB: D1Database
  readonly STUDIO_ASSETS: R2Bucket
  readonly WORKER_CONNECTIONS: DurableObjectNamespace
  readonly ASSETS: Fetcher
  readonly MODE?: string
  readonly STUDIO_ORIGIN?: string
  readonly STUDIO_OWNER_EMAIL?: string
  readonly BETTER_AUTH_SECRET?: string
  readonly GOOGLE_CLIENT_ID?: string
  readonly GOOGLE_CLIENT_SECRET?: string
}

export const isDevelopment = (env: Pick<StudioEnv, 'MODE'>): boolean => env.MODE === 'development'
