// What the app and the server agree on about connected apps (connected-apps.md): an app as the API
// shows it, a handed token, and the shell's postMessage bridge.
import { z } from 'zod'
import { roles } from './roles'
import { scopes } from './scopes'

export const appStatusSchema = z.enum(['pending', 'approved', 'disabled'])

export const appEntrySchema = z.object({
  id: z.string(),
  label: z.string(),
  path: z.string(),
  /** The game it is a tool of, by the name its house tells the studio. */
  game: z.string().optional(),
})

export type AppEntry = z.infer<typeof appEntrySchema>

export const appDestinationSchema = z.object({
  id: z.string(),
  label: z.string(),
  kinds: z.array(z.string()),
  endpoint: z.string(),
})

export const appViewSchema = z.object({
  id: z.string(),
  name: z.string(),
  origin: z.string(),
  icon: z.string(),
  status: appStatusSchema,
  entries: z.array(appEntrySchema),
  destinations: z.array(appDestinationSchema),
  approvedScopes: z.array(z.enum(scopes)),
  pendingScopes: z.array(z.enum(scopes)),
  readAt: z.string(),
  readErrors: z.array(z.string()).nullable(),
  // Whether the person reading installed it; the people the owner allowed it, for the owner only.
  installed: z.boolean(),
  allowedMembers: z.array(z.string()).nullable(),
})

export type AppView = z.infer<typeof appViewSchema>

export const approvedAppSchema = z.object({ app: appViewSchema, secret: z.string().nullable() })

export const rotatedSecretSchema = z.object({ secret: z.string() })

export const handedTokenSchema = z.object({
  token: z.string(),
  // An ISO 8601 instant.
  expiresAt: z.iso.datetime(),
  scopes: z.array(z.enum(scopes)),
  member: z.object({ id: z.string(), name: z.string(), role: z.enum(roles) }),
})

export type HandedToken = z.infer<typeof handedTokenSchema>

/** The studio is dark (visual-language.md, Open); the theme travels so an app can follow it. */
export type StudioTheme = 'dark'

/** How long an app has to say `app:ready` before the shell shows its error state. */
export const APP_READY_TIMEOUT_MS = 10_000

/** The iframe's sandbox (connected-apps.md, In the shell). */
export const APP_FRAME_SANDBOX =
  'allow-scripts allow-same-origin allow-forms allow-downloads allow-popups'

const appMessageSchema = z.discriminatedUnion('type', [
  z.object({ type: z.literal('app:ready'), version: z.string().max(40).optional() }),
  z.object({ type: z.literal('app:token') }),
  z.object({
    type: z.literal('app:navigate'),
    path: z
      .string()
      .regex(/^\/(?!\/)/)
      .max(500),
  }),
  z.object({
    type: z.literal('app:notify'),
    level: z.enum(['info', 'success', 'warning', 'error']),
    message: z.string().trim().min(1).max(300),
  }),
])

/** A message an app may post to the studio; anything else is dropped. */
export type AppMessage = z.infer<typeof appMessageSchema>

export const parseAppMessage = (data: unknown): AppMessage | undefined => {
  const parsed = appMessageSchema.safeParse(data)
  return parsed.success ? parsed.data : undefined
}

/** A message the studio posts to an app. */
export type StudioMessage =
  | {
      readonly type: 'studio:session'
      readonly token: string
      readonly expiresAt: string
      readonly member: HandedToken['member']
      readonly theme: StudioTheme
    }
  | { readonly type: 'studio:navigate'; readonly path: string }
  | { readonly type: 'studio:theme'; readonly theme: StudioTheme }

/** One page of an app, as the studio leads to it. */
export type AppTool = { readonly appId: string; readonly entryId: string; readonly label: string }

/** The pages of the apps that a person has installed: those that are tools of `game`, or all of them. */
export const appTools = (
  apps: ReadonlyArray<Pick<AppView, 'id' | 'status' | 'installed' | 'entries'>>,
  game?: string | null,
): ReadonlyArray<AppTool> =>
  apps
    .filter((app) => app.status === 'approved' && app.installed)
    .flatMap((app) =>
      app.entries
        .filter((entry) => game === undefined || (game !== null && entry.game === game))
        .map((entry) => ({ appId: app.id, entryId: entry.id, label: entry.label })),
    )

const trimSlashes = (path: string) => path.replace(/^\/+|\/+$/g, '')

/** The app URL an entry opens at, with the rest of the studio path after it. */
export const appFrameUrl = (origin: string, entry: AppEntry, rest: string): string => {
  const base = trimSlashes(entry.path)
  const tail = trimSlashes(rest)
  const path = [base, tail].filter((part) => part !== '').join('/')
  return `${origin}/${path}`
}

/**
 * Where the studio shows an app path: under the entry whose path holds it most closely, the rest
 * after it; a path under no entry stays on the current entry (connected-apps.md, Messages).
 */
export const studioPathOf = (
  app: Pick<AppView, 'id' | 'entries'>,
  currentEntryId: string,
  appPath: string,
): string => {
  const [pathOnly = ''] = appPath.split(/[?#]/)
  const query = appPath.slice(pathOnly.length)
  const holds = (entry: AppEntry) => {
    const base = `/${trimSlashes(entry.path)}`
    return base === '/' || pathOnly === base || pathOnly.startsWith(`${base}/`)
  }
  const holding = app.entries
    .filter(holds)
    .toSorted((left, right) => trimSlashes(right.path).length - trimSlashes(left.path).length)
  const entry = holding[0]
  if (!entry) return `/apps/${app.id}/${currentEntryId}${query}`
  const rest = trimSlashes(pathOnly.slice(`/${trimSlashes(entry.path)}`.length))
  return `/apps/${app.id}/${entry.id}${rest === '' ? '' : `/${rest}`}${query}`
}
