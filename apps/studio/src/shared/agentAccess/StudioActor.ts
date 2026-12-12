/**
 * Who acted in the studio, and how (docs/specs/015-studio/agent-access.md#actors). The kind is decided
 * by the server from the credential: a person signed in to the dashboard, an agent holding a studio
 * agent token, or the system (the rating pipeline, account erasure) moving a set on its own.
 */

import { PlayerUid, Result } from '../kernel'
import { Text } from '../kernel'
import type { Role } from '../roles'
import { uidHash } from './secrets'

export const STUDIO_ACTOR_KINDS = ['person', 'agent', 'system'] as const
export type StudioActorKind = (typeof STUDIO_ACTOR_KINDS)[number]

export type StudioActor = {
  readonly kind: StudioActorKind
  readonly uid: PlayerUid
  /** How the actor is named in audit entries and status notes; never a raw uid. */
  readonly label: string
  /** The agent token the actor holds; null for people and the system. */
  readonly tokenId: string | null
}

/** The uid the system acts under, as the anonymous feedback reporter has one: no player's. */
const SYSTEM_ACTOR_UID: PlayerUid = Result.valueOrThrow(
  PlayerUid.parse('system'),
  'The system actor uid',
)

const systemActor = (label: string): StudioActor => ({
  kind: 'system',
  uid: SYSTEM_ACTOR_UID,
  label,
  tokenId: null,
})

const onBehalfOf = async (name: string, uid: PlayerUid): Promise<string> =>
  `${name} (on behalf of ${await uidHash(uid)})`

export const StudioActor = {
  /** The actor of an operator whose session the API verified, labelled by name, email or uid hash. */
  person: async (operator: {
    readonly uid: PlayerUid
    readonly name: string
    readonly email: string | null
  }): Promise<StudioActor> => {
    const label =
      Text.nonEmpty(operator.name) ?? Text.nonEmpty(operator.email) ?? (await uidHash(operator.uid))
    return { kind: 'person', uid: operator.uid, label, tokenId: null }
  },

  /** The actor of a verified agent token. */
  agent: async (token: {
    readonly uid: PlayerUid
    readonly label: string
    readonly tokenId: string
  }): Promise<StudioActor> => ({
    kind: 'agent',
    uid: token.uid,
    label: await onBehalfOf(token.label, token.uid),
    tokenId: token.tokenId,
  }),

  /** The rating pipeline: moves a set on its players' verdicts alone. */
  ratingPipeline: systemActor('rating pipeline'),

  /** Account erasure: takes a set made from an erased player's photo out of play. */
  accountErasure: systemActor('account erasure'),

  /** A person acting from the game's rating screen, forwarded by the platform API. */
  ratingScreen: async (uid: PlayerUid): Promise<StudioActor> => ({
    kind: 'person',
    uid,
    label: await onBehalfOf('rating screen', uid),
    tokenId: null,
  }),

  /** True for a person: someone signed in to the studio in their own browser. */
  isPerson: (actor: StudioActor): boolean => actor.kind === 'person',

  /** True for the team's owner acting in person: the only actor who may withdraw without a reason. */
  isOwnerInPerson: (actor: StudioActor, role: Role): boolean =>
    role === 'owner' && actor.kind === 'person',
} as const
