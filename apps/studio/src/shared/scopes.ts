// API scopes (public-api.md, Resources). A member's session holds every scope but team:write,
// which is the owner's alone; agent and app tokens hold what was approved for them.
import type { Role } from './roles'

export const scopes = [
  'jobs:run',
  'jobs:read',
  'assets:read',
  'assets:write',
  'assets:deliver',
  'review:read',
  'review:write',
  'content:read',
  'content:write',
  'models:read',
  'workers:read',
  'team:read',
  'team:write',
] as const

export type Scope = (typeof scopes)[number]

const OWNER_ONLY: ReadonlySet<Scope> = new Set(['team:write'])

export const sessionScopes = (role: Role): ReadonlySet<Scope> =>
  new Set(role === 'owner' ? scopes : scopes.filter((scope) => !OWNER_ONLY.has(scope)))
