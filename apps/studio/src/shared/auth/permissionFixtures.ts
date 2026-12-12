/** Permission fixtures for studio route tests. */

import { aPlayerUid } from '../kernel/testing'
import type { Permission } from '../kernel'

const GRANTED_AT = '2026-01-01T00:00:00.000Z'

/** A platform admin: may author every game. */
export const adminPermissions = (): Permission[] => [
  { uid: aPlayerUid('admin-uid'), role: 'admin', scope: '*', grantedAt: GRANTED_AT },
]

/** A creator holding a creator role on each of `projects`. */
export const creatorPermissions = (...projects: string[]): Permission[] =>
  projects.map((scope) => ({
    uid: aPlayerUid('creator-uid'),
    role: 'creator',
    scope,
    grantedAt: GRANTED_AT,
  }))
