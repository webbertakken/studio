// The Worker's bindings and settings (architecture.md, Environment).

export type StudioEnv = {
  readonly STUDIO_DB: D1Database
  readonly STUDIO_ASSETS: R2Bucket
  readonly WORKER_CONNECTIONS: DurableObjectNamespace
  readonly LENDING_ROAD: DurableObjectNamespace
  readonly ASSETS: Fetcher
  /** Limit by network on what anyone may post under /api/auth. */
  readonly AUTH_RATE_LIMIT?: RateLimit | undefined
  /** Limit by network on worker registration and agent sign-in requests. */
  readonly REGISTER_REQUEST_RATE_LIMIT?: RateLimit | undefined
  /** Cloudflare Email Service, sender sign-in@studio.takken.io: sign-in links; absent, none are offered. */
  readonly SIGN_IN_EMAIL?: SendEmail | undefined
  /** Per-member limit on browser log uploads. */
  readonly CLIENT_LOG_RATE_LIMIT?: RateLimit | undefined
  /** Where Runa's relay takes the words this studio wants written (brainstorming.md, Words). */
  readonly RUNA_RELAY?: string | undefined
  /** Signs what the relay is told, and the keys that let Runa answer (a secret); absent in development. */
  readonly RUNA_WEBHOOK_SECRET?: string | undefined
  /** The studio's own project at Reflex, which keeps and answers its reports (reports.md, Reflex). */
  readonly REFLEX_PROJECT?: string | undefined
  /** The key of the account's sites there (a secret); without it a report waits in the studio. */
  readonly REFLEX_SITE_KEY?: string | undefined
  readonly MODE?: string | undefined
  readonly STUDIO_ORIGIN?: string | undefined
  readonly STUDIO_OWNER_EMAIL?: string | undefined
  /** The owner's further sign-in addresses, comma separated (a secret): a verified one signs in as the owner. */
  readonly STUDIO_OWNER_SIGN_IN_EMAILS?: string | undefined
  readonly BETTER_AUTH_SECRET?: string | undefined
  readonly GOOGLE_CLIENT_ID?: string | undefined
  readonly GOOGLE_CLIENT_SECRET?: string | undefined
  /** Hosted providers' keys (architecture.md, Hosted providers): absent means not configured. */
  readonly BFL_API_KEY?: string | undefined
  readonly REPLICATE_API_TOKEN?: string | undefined
  readonly APIFRAME_API_KEY?: string | undefined
  readonly ELEVENLABS_API_KEY?: string | undefined
  /** Development only: the fake hosted providers' base URLs. */
  readonly BFL_API_BASE?: string | undefined
  readonly REPLICATE_API_BASE?: string | undefined
}

export const isDevelopment = (env: Pick<StudioEnv, 'MODE'>): boolean => env.MODE === 'development'
