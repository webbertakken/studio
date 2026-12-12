import type { PlayerUid } from '../../fabric/player/PlayerUid'
import { PLATFORM_OWNER_UID } from './constants'

/**
 * Whether `uid` is the platform owner's. The one check for anything only the owner in person may do
 * (the Find the Differences rating screen's Retire, RULES §12.11.9): the API refuses everyone else,
 * and the client shows the control by the same test, so the two never drift. A server also refuses
 * a script's token for the owner's uid; a browser session is never a script.
 */
export const isPlatformOwner = (uid: PlayerUid | null | undefined): boolean =>
  uid === PLATFORM_OWNER_UID
