/**
 * Rotation is out of reach for agents (docs/specs/015-studio/agent-access.md#rotation-is-out-of-reach-for-agents):
 * a set in rotation (`testing` or `live`) leaves it only on its players' verdicts (the rating pipeline),
 * or by a person. An agent, whatever role its operator holds, never takes a set out.
 */

import { ContentSetStatus } from '../kernel'
import type { StudioActor } from './StudioActor'

export const RotationExit = {
  /** True when `actor` may not move a set from `from` to `to`: it leaves rotation and the actor is automation. */
  refused: (actor: StudioActor, from: ContentSetStatus, to: ContentSetStatus): boolean =>
    ContentSetStatus.isServable(from) && !ContentSetStatus.isServable(to) && actor.kind === 'agent',
} as const
