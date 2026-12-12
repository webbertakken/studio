import { Result } from '../../fabric/patterns/Result'
import { PlayerUid } from '../../fabric/player/PlayerUid'
import type { PermissionRole } from './types'

/** All valid permission roles */
export const PERMISSION_ROLES: readonly PermissionRole[] = [
  'admin',
  'creator',
  'alpha-tester',
  'test-account',
] as const

/** Roles held only over everything (`*`): no game scope suits them (docs/specs/006-identity/permissions.md). */
export const WHOLE_SCOPE_ROLES: readonly PermissionRole[] = ['admin', 'test-account']

/**
 * Roles whose holder, at scope `*`, stands on no public board, a family board and the global rank
 * included; its owner still sees their own score. An admin stands on the boards
 * (docs/specs/018-progression/boards.md#trust).
 */
export const OFF_BOARD_ROLES: readonly PermissionRole[] = ['test-account']

/** The prototype/playground project ID, auto-available to any creator */
export const PROTOTYPE_PROJECT_ID = '__prototype__'

/**
 * The platform owner's uid (kept from Firebase by the identity import). Used as the initial admin in the
 * permissions seed migration AND as the identity every dev-bypass route
 * assumes when `MODE=development && BYPASS_AUTH=true` — so local dev
 * behaves identically to the real admin user in prod, without synthesising
 * per-request permissions in handler code.
 */
export const PLATFORM_OWNER_UID: PlayerUid = Result.valueOrThrow(
  PlayerUid.parse('1AOF6EbGOjWhcUUqg05BxefXCUn1'),
  'The platform owner uid',
)
