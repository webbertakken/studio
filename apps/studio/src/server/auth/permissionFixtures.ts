/** Permission fixtures for studio route tests. */

import type { Permission } from '../../shared/kernel'
import { aPlayerUid } from '../../shared/kernel/testing'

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
