import { Codec } from '../../fabric/codec/combinators'
import type { Decoder } from '../../fabric/codec/Decoder'
import { Tolerant } from '../../fabric/codec/tolerant'
import type { GameId } from '../../fabric/gameCatalog/GameId'
import { PlayerUid } from '../../fabric/player/PlayerUid'
import { GameStage } from '../gameCatalog/GameStage'
import {
  OFF_BOARD_ROLES,
  PERMISSION_ROLES,
  PROTOTYPE_PROJECT_ID,
  WHOLE_SCOPE_ROLES,
} from './constants'
import type { PermissionRole, PermissionScope } from './types'

// ============================================================================
// Types
// ============================================================================

/** A permission record linking a user to a role within a scope */
export type Permission = {
  readonly uid: PlayerUid
  readonly role: PermissionRole
  readonly scope: PermissionScope
  readonly grantedAt: string
}

/** `GET /api/permissions/me`: the caller's permissions; one of a role newer than this build knows is dropped. */
export const decodePermissionRecords: Decoder<Permission[]> = Tolerant.list(
  Codec.object({
    uid: PlayerUid.parse,
    role: Codec.growable(PERMISSION_ROLES),
    scope: Codec.string,
    grantedAt: Codec.string,
  }),
  'permission',
)

// ============================================================================
// Permission Namespace — Pure Functions
// ============================================================================

/**
 * Permission namespace — pure functions for querying permission arrays.
 * Follows the FP namespace pattern used throughout the domain package.
 */
export const Permission = {
  /** Check whether the permissions array contains an admin:* entry */
  isAdmin: (permissions: readonly Permission[]): boolean =>
    permissions.some((p) => p.role === 'admin' && p.scope === '*'),

  /** A role held only over everything (`*`): `admin` and `test-account`. */
  takesWholeScope: (role: PermissionRole): boolean => WHOLE_SCOPE_ROLES.includes(role),

  /**
   * Whether the holder stands on no public board (docs/specs/018-progression/boards.md#trust): a
   * test account, at scope `*`.
   */
  standsOffBoards: (permissions: readonly Permission[]): boolean =>
    permissions.some((p) => OFF_BOARD_ROLES.includes(p.role) && p.scope === '*'),

  /** Check whether the permissions array contains at least one entry with the given role */
  hasRole: (permissions: readonly Permission[], role: PermissionRole): boolean =>
    permissions.some((p) => p.role === role),

  /** Check whether the permissions array contains an entry matching both role and scope */
  hasScope: (permissions: readonly Permission[], role: PermissionRole, scope: string): boolean =>
    permissions.some((p) => p.role === role && p.scope === scope),

  /** Return all scope values for a given role */
  getScopes: (permissions: readonly Permission[], role: PermissionRole): string[] =>
    permissions.filter((p) => p.role === role).map((p) => p.scope),

  /**
   * Return project IDs the user can access as a creator.
   * Automatically includes `__prototype__` if the user has any creator permission.
   */
  getCreatorProjects: (permissions: readonly Permission[]): string[] => {
    const creatorScopes = Permission.getScopes(permissions, 'creator')
    if (creatorScopes.length === 0) return []
    return [...creatorScopes, PROTOTYPE_PROJECT_ID]
  },

  /** Check whether a user may author a project in the studio: admins always, creators on their projects */
  canCreateFor: (permissions: readonly Permission[], projectId: string): boolean =>
    Permission.isAdmin(permissions) ||
    Permission.getCreatorProjects(permissions).includes(projectId),

  /** Whether a user may sign in to the studio at all: an admin, or a creator of at least one game */
  canOpenStudio: (permissions: readonly Permission[]): boolean =>
    Permission.isAdmin(permissions) || Permission.hasRole(permissions, 'creator'),

  /**
   * Alpha access to a game, whatever its stage, before the previews switch: an admin, or an alpha tester for every game (`*`) or for
   * this one. Games with alpha content of their own (Logic Puzzles' alpha families) read it.
   */
  hasAlphaAccess: (permissions: readonly Permission[], gameId: GameId): boolean =>
    Permission.isAdmin(permissions) ||
    permissions.some(
      (permission) =>
        permission.role === 'alpha-tester' &&
        (permission.scope === '*' || permission.scope === gameId),
    ),

  /** Who is offered the Show unbuilt previews switch: an admin, or any alpha tester. */
  canShowPreviews: (permissions: readonly Permission[]): boolean =>
    Permission.isAdmin(permissions) || Permission.hasRole(permissions, 'alpha-tester'),

  /** Previews start shown for an admin and hidden for an alpha tester, until they choose. */
  previewsShownByDefault: (permissions: readonly Permission[]): boolean =>
    Permission.isAdmin(permissions),

  /**
   * Whether a viewer sees previews: only one offered the switch, by their choice in this browser, or
   * by default (`null`: they never flipped it).
   */
  previewsShown: (permissions: readonly Permission[], choice: boolean | null): boolean =>
    Permission.canShowPreviews(permissions) &&
    (choice ?? Permission.previewsShownByDefault(permissions)),

  /**
   * Whether a viewer may see and play a game (docs/specs/008-game-platform/game-release-status.md):
   * a public game always; an alpha game only while previews are shown, with alpha access to it.
   */
  canAccessGame: (
    permissions: readonly Permission[],
    gameId: GameId,
    stage: GameStage,
    previewsShown: boolean,
  ): boolean =>
    GameStage.isPublic(stage) || (previewsShown && Permission.hasAlphaAccess(permissions, gameId)),

  /** The games a viewer may see and play, in their order. */
  filterVisibleGames: <T extends { readonly id: GameId; readonly stage: GameStage }>(
    permissions: readonly Permission[],
    games: readonly T[],
    previewsShown: boolean,
  ): T[] =>
    games.filter((game) =>
      Permission.canAccessGame(permissions, game.id, game.stage, previewsShown),
    ),
} as const
