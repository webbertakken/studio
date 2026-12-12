/**
 * Withdrawals: changes that take something out of play or out of the pool
 * (docs/specs/015-studio/agent-access.md#withdrawals-and-reasons). Every actor but the owner in
 * person must give a reason for one.
 */

import { ContentSetStatus } from '../kernel'
import type { Role } from '../roles'
import { StudioActor } from './StudioActor'

export type Withdrawal =
  | 'retire'
  | 'archive'
  | 'discard'
  | 'flag'
  | 'demote'
  | 'delete'
  | 'reject'
  | 'pause'

export const Withdrawal = {
  /** The withdrawal a photo-set status change makes, or null when it makes none. */
  ofStatusChange: (from: ContentSetStatus, to: ContentSetStatus): Withdrawal | null => {
    if (to === 'retired') return 'retire'
    if (to === 'archived') return 'archive'
    if (to === 'discarded') return 'discard'
    if (to === 'flagged') return 'flag'
    if (ContentSetStatus.isServable(from) && !ContentSetStatus.isServable(to)) return 'demote'
    return null
  },

  /** True when `actor`, holding `role`, makes `withdrawal` without the reason it owes. */
  missingReason: (
    acting: { readonly actor: StudioActor; readonly role: Role },
    withdrawal: Withdrawal | null,
    reason: string | null,
  ): boolean =>
    withdrawal !== null &&
    reason === null &&
    !StudioActor.isOwnerInPerson(acting.actor, acting.role),
} as const
