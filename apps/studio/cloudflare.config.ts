import { bindings, defineConfig, defineWorker, exports, triggers } from 'cf/config'
import { resolve } from 'node:path'
import { localSettings } from './build/localSettings.ts'

const NAME = 'takken-studio'

/** The Worker as production runs it. */
export const worker = defineWorker({
  // Not "studio": minis' own studio Worker holds that name until it retires.
  name: NAME,
  entrypoint: './src/server/index.ts',
  compatibilityDate: '2026-12-01',
  // fetch_redirect_error: manifest reads and deliveries refuse redirects (apps.ts, deliveries.ts).
  // global_fetch_strictly_public: Runa's relay is a Worker of the same account, reached by its public address.
  compatibilityFlags: ['nodejs_compat', 'fetch_redirect_error', 'global_fetch_strictly_public'],
  workersDev: false,
  // The studio's own host; Cloudflare keeps its DNS record and certificate.
  domains: ['studio.takken.io'],
  observability: { enabled: true, headSamplingRate: 1 },
  // The app: Vite builds its files; the Worker answers /api and the worker wire first.
  assets: {
    notFoundHandling: 'single-page-application',
    runWorkerFirst: ['/api/*', '/graphics/api/*', '/.well-known/jwks.json'],
  },
  // The hosted sweep every five minutes (src/server/index.ts).
  triggers: [triggers.scheduled({ schedule: '*/5 * * * *' })],
  exports: {
    WorkerConnections: exports.durableObject({ storage: 'sqlite' }),
    LendingRoad: exports.durableObject({ storage: 'sqlite' }),
  },
  env: {
    // The Worker's secrets are not declared: a declared secret must exist to deploy, and most are optional.
    // A deploy keeps every secret the Worker holds (architecture.md, Environment).
    MODE: bindings.text('production'),
    STUDIO_ORIGIN: bindings.text('https://studio.takken.io'),
    STUDIO_OWNER_EMAIL: bindings.text('webber@takken.io'),
    STUDIO_DB: bindings.d1({ name: 'studio', id: 'd513ca5a-e4da-4bfd-a109-016294bac307' }),
    STUDIO_ASSETS: bindings.r2({ name: 'studio-assets' }),
    WORKER_CONNECTIONS: bindings.durableObject({ worker: NAME, exportName: 'WorkerConnections' }),
    LENDING_ROAD: bindings.durableObject({ worker: NAME, exportName: 'LendingRoad' }),
    // Runa's relay: Claude writes the words, and she brings them (brainstorming.md, Words).
    RUNA_RELAY: bindings.text('https://runa-relay.webber.workers.dev/studio/webhook'),
    // Reports go to the studio's own project at Reflex, and the answers come from there (reports.md, Reflex).
    REFLEX_PROJECT: bindings.text('https://reflex.webber.workers.dev/webbertakken/studio'),
    // Sign-in links, from the sending subdomain studio.takken.io (Cloudflare Email Service).
    SIGN_IN_EMAIL: bindings.sendEmail({ allowedSenderAddresses: ['sign-in@studio.takken.io'] }),
    // Rate-limit namespaces are account-wide: minis' API holds 1001-1002 and its studio 2001-2002.
    REGISTER_REQUEST_RATE_LIMIT: bindings.rateLimit({
      namespace: '3001',
      simple: { limit: 10, period: 60 },
    }),
    CLIENT_LOG_RATE_LIMIT: bindings.rateLimit({
      namespace: '3002',
      simple: { limit: 30, period: 60 },
    }),
    // Whatever anyone posts under /api/auth, by network (architecture.md, What a stranger may write).
    AUTH_RATE_LIMIT: bindings.rateLimit({
      namespace: '3004',
      simple: { limit: 20, period: 60 },
    }),
  },
})

/** What development binds: it tells Runa and Reflex of nothing, and its words are the fixed ones. */
const { RUNA_RELAY: _, REFLEX_PROJECT: __, ...localEnv } = worker.env

/** Development runs the same Worker with the settings in .dev.vars; every other mode is production's. */
export const configFor = (mode: string | undefined, settingsFile: string) => ({
  worker:
    mode === 'development'
      ? { ...worker, env: { ...localEnv, ...localSettings(settingsFile) } }
      : worker,
})

export default defineConfig(({ mode }) =>
  configFor(mode, resolve(import.meta.dirname, '.dev.vars')),
)
