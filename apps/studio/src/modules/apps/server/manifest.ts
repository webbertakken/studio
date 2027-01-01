// The connected-app manifest (connected-apps.md, Manifest): read, validated, every error named.
import { z } from 'zod'
import { gameSlug } from '../../../shared/games/gamesApi'
import { type Scope, scopes } from '../../../shared/scopes'

export const MANIFEST_PATH = '/.well-known/studio-app.json'

/** Scopes no app is ever given (public-api.md: team:write is the owner's alone). */
const NEVER_GRANTED: ReadonlySet<Scope> = new Set(['team:write'])

const slug = z.string().regex(/^[a-z][a-z0-9-]{0,39}$/, 'must be a lowercase slug')
const label = z.string().trim().min(1).max(60)

const entry = z.object({
  id: slug,
  label,
  path: z
    .string()
    .regex(/^\/(?!\/)[^\s]*$/, 'must be a path on the app, starting with one /')
    .max(200),
  /** The game it is a tool of, by the name its house tells the studio. */
  game: gameSlug.optional(),
})

const destination = z.object({
  id: slug,
  label,
  kinds: z.array(z.string().regex(/^[a-z][a-z0-9_]{0,31}$/)).min(1),
  endpoint: z.url(),
})

const appScope = z.enum(scopes).refine((scope) => !NEVER_GRANTED.has(scope), {
  message: 'team:write is the owner’s alone and never granted to an app',
})

const manifestShape = z.object({
  manifestVersion: z.literal(1),
  id: slug,
  name: label,
  origin: z.url(),
  icon: z.url(),
  entries: z.array(entry).min(1).max(20),
  scopes: z.array(appScope).max(scopes.length),
  destinations: z.array(destination).max(10),
})

export type AppManifest = z.infer<typeof manifestShape>

export type ManifestReading =
  | { readonly ok: true; readonly manifest: AppManifest }
  | { readonly ok: false; readonly errors: ReadonlyArray<string> }

const LOOPBACK: ReadonlySet<string> = new Set(['localhost', '127.0.0.1', '[::1]'])

/** An app origin: https, or http on a loopback host for local development. */
export const isAppOrigin = (origin: string): boolean => {
  const url = URL.parse(origin)
  if (url === null || url.origin !== origin.replace(/\/+$/, '')) return false
  return url.protocol === 'https:' || (url.protocol === 'http:' && LOOPBACK.has(url.hostname))
}

const onOrigin = (url: string, origin: string): boolean => URL.parse(url)?.origin === origin

const duplicates = (ids: ReadonlyArray<string>): ReadonlyArray<string> => [
  ...new Set(ids.filter((id, index) => ids.indexOf(id) !== index)),
]

/** Rules that need the whole manifest and the origin it was read from. */
const placementErrors = (manifest: AppManifest, origin: string): string[] => {
  const errors: string[] = []
  if (manifest.origin.replace(/\/+$/, '') !== origin)
    errors.push(`origin: must be ${origin}, where the manifest was read`)
  if (!onOrigin(manifest.icon, origin)) errors.push(`icon: must be on ${origin}`)
  manifest.destinations.forEach((each, index) => {
    if (!onOrigin(each.endpoint, origin))
      errors.push(`destinations.${index}.endpoint: must be on ${origin}`)
  })
  const entryDuplicates = duplicates(manifest.entries.map((each) => each.id))
  if (entryDuplicates.length > 0)
    errors.push(`entries: ids must be unique (${entryDuplicates.join(', ')})`)
  const destinationDuplicates = duplicates(manifest.destinations.map((each) => each.id))
  if (destinationDuplicates.length > 0)
    errors.push(`destinations: ids must be unique (${destinationDuplicates.join(', ')})`)
  return errors
}

/** Read a manifest fetched from `origin`; an invalid one answers every error it has. */
export const parseManifest = (value: unknown, fetchedFrom: string): ManifestReading => {
  const origin = fetchedFrom.replace(/\/+$/, '')
  if (!isAppOrigin(origin))
    return { ok: false, errors: [`origin: ${origin} must be https (http only on loopback)`] }
  const parsed = manifestShape.safeParse(value)
  if (!parsed.success)
    return {
      ok: false,
      errors: parsed.error.issues.map((issue) => `${issue.path.join('.')}: ${issue.message}`),
    }
  const errors = placementErrors(parsed.data, origin)
  return errors.length === 0 ? { ok: true, manifest: parsed.data } : { ok: false, errors }
}
