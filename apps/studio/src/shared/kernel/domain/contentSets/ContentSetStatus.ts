/**
 * The content-set lifecycle (docs/specs/015-studio/content-sets.md#moves): which role may move a set
 * from one status to another, and what a move does to the set. The system's moves follow the
 * content type's verdict policy (`Verdict.automaticStatus`).
 */

import { isOneOf } from '../../fabric/patterns/isOneOf'
import { FlagPolicy, type FlagRule, type VerdictPolicy } from './ContentType'
import type {
  ContentActorRole,
  ContentSet,
  ContentSetStatus as Status,
  ServableStatus,
} from './types'

/** Where a content set is in its lifecycle (`types.ts` documents each status). */
export type ContentSetStatus = Status

/** Every status, in lifecycle order. */
export const CONTENT_SET_STATUSES: ReadonlyArray<Status> = [
  'draft',
  'inReview',
  'testing',
  'live',
  'retired',
  'archived',
  'discarded',
  'flagged',
]

type Edge = readonly [Status, Status]

const CREATOR_EDGES: ReadonlyArray<Edge> = [
  ['draft', 'inReview'],
  ['inReview', 'draft'],
]

const ADMIN_EDGES: ReadonlyArray<Edge> = [
  ...CREATOR_EDGES,
  ['inReview', 'testing'],
  ['testing', 'inReview'],
  // An admin may promote early, at any count.
  ['testing', 'live'],
  ['live', 'inReview'],
  ['draft', 'retired'],
  ['inReview', 'retired'],
  ['testing', 'retired'],
  ['live', 'retired'],
  // The discard queue: restore to testing, retire, or back to draft.
  ['discarded', 'testing'],
  ['discarded', 'retired'],
  ['discarded', 'draft'],
  // The family-friendly queue: verified back where it came from, or discard.
  ['flagged', 'testing'],
  ['flagged', 'live'],
  ['flagged', 'discarded'],
  ['flagged', 'retired'],
  // The retired queue: confirm, archiving the set, or back to draft. Archived returns to draft.
  ['retired', 'archived'],
  ['retired', 'draft'],
  ['archived', 'draft'],
]

/** Where one flag target takes a servable set: out of rotation from either, or a live set back to testing. */
const flagEdges = (moveTo: FlagRule['moveTo']): Edge[] =>
  moveTo === 'testing'
    ? [['live', 'testing']]
    : [
        ['testing', moveTo],
        ['live', moveTo],
      ]

/** The verdict pipeline's moves under `policy`: promote, discard when it discards, and its flag moves. */
const systemEdges = (policy: VerdictPolicy): Edge[] => [
  ['testing', 'live'],
  ...(policy.discard === null ? [] : [['testing', 'discarded'] as const]),
  ...FlagPolicy.rules(policy.flags).flatMap((rule) => flagEdges(rule.moveTo)),
]

const edgesOf = (role: ContentActorRole, policy: VerdictPolicy): ReadonlyArray<Edge> => {
  if (role === 'creator') return CREATOR_EDGES
  if (role === 'admin') return ADMIN_EDGES
  return systemEdges(policy)
}

const flaggedFromOf = (status: Status): ServableStatus | null =>
  status === 'testing' || status === 'live' ? status : null

export const ContentSetStatus = {
  /** True for a known status. */
  isStatus: (value: unknown): value is Status => isOneOf(CONTENT_SET_STATUSES, value),

  /** The verdict pipeline's moves under `policy`. */
  systemEdges,

  /** True when `role` may move a set from `from` to `to` under the content type's `policy`. */
  canTransition: (
    from: Status,
    to: Status,
    role: ContentActorRole,
    policy: VerdictPolicy,
  ): boolean => {
    if (from === to) return false
    return edgesOf(role, policy).some(([edge, target]) => edge === from && target === to)
  },

  /**
   * `canTransition` for a stored set: a flagged set returns to `live` only when it was flagged from
   * `live`, so verifying never promotes a testing set.
   */
  canTransitionSet: (
    set: Pick<ContentSet, 'status' | 'flaggedFrom'>,
    to: Status,
    role: ContentActorRole,
    policy: VerdictPolicy,
  ): boolean => {
    if (!ContentSetStatus.canTransition(set.status, to, role, policy)) return false
    return !(set.status === 'flagged' && to === 'live' && set.flaggedFrom !== 'live')
  },

  /** Where verifying a flagged set family friendly returns it: the status it was flagged from. */
  verifyTarget: (set: Pick<ContentSet, 'flaggedFrom'>): ServableStatus =>
    set.flaggedFrom ?? 'testing',

  /**
   * A set after an allowed move to `to` at `now`. Entering testing from review or from the discard
   * queue starts a fresh testing run; leaving the family-friendly queue for testing or live marks the
   * set verified family friendly and keeps its run; flags sending a live set back to testing keep
   * its run, so its flags hold it; flagging remembers where the set came from.
   */
  applyTransition: <T extends ContentSet>(set: T, to: Status, now: string): T => {
    const verified = set.status === 'flagged' && (to === 'testing' || to === 'live')
    const freshRun = to === 'testing' && !verified && set.status !== 'live'
    return {
      ...set,
      status: to,
      updatedAt: now,
      testingSince: freshRun ? now : set.testingSince,
      familyFriendlyVerified: set.familyFriendlyVerified || verified,
      flaggedFrom: to === 'flagged' ? flaggedFromOf(set.status) : null,
    }
  },

  /** A set held by its flags, verified family friendly where it is: status and run kept. */
  verifyInPlace: <T extends ContentSet>(set: T, now: string): T => ({
    ...set,
    familyFriendlyVerified: true,
    updatedAt: now,
  }),

  /** True when a set in this status is served to players (and rated by them). */
  isServable: (status: unknown): status is ServableStatus =>
    status === 'testing' || status === 'live',
} as const
