/**
 * The agent access wire contract (docs/specs/015-studio/agent-access.md#the-studio-cli),
 * shared by the studio Worker, the dashboard and the CLI. Times are ISO strings.
 */

import type { ContentStatusNote, Permission } from '../kernel'
import type { StudioActor, StudioActorKind } from './StudioActor'

/** A content set's latest status change, kept on the set, with the studio's actor kinds. */
export type StudioStatusNote = ContentStatusNote<StudioActorKind>

export const STUDIO_AUDIT_ACTIONS = [
  'photoSetStatusChanged',
  'photoSetTierChanged',
  'photoSetProvenanceChanged',
  'photoSetDeleted',
  'submissionAccepted',
  'submissionRejected',
  'baseImageUploaded',
  'baseImageAccepted',
  'baseImageRejected',
  'photoSetStartedFromPool',
  'photoSetPictureChanged',
  'photoSetReturnedToPool',
  'acceptedImageRejected',
  'agentLoginApproved',
  'agentLoginDenied',
  'agentTokenMinted',
  'agentTokenRevoked',
  'agentTokenReuseRefused',
  'agentRequest',
  'modelRoleDefaultChanged',
  'modelRoleOverrideChanged',
  'puzzleStatusChanged',
  'puzzlesImported',
  'bankPublished',
  'doodleDrawingsImported',
  'doodleDrawingReviewed',
  'doodleWordApproved',
  'doodleDrawingsPublished',
  'doodleDrawingsPrescreened',
  'glimpsePictureStatusChanged',
  'glimpsePictureReviewed',
  'glimpsePictureReviewCarried',
  'glimpsePictureDeleted',
  'glimpsePictureLessonPublished',
  'triviaQuestionStatusChanged',
  'workerPaused',
  'workerResumed',
] as const
export type StudioAuditAction = (typeof STUDIO_AUDIT_ACTIONS)[number]

/** What an audit entry records beyond its action and target. */
export type StudioAuditDetail = Readonly<Record<string, string | number | boolean | null>>

/** One audited change, as the studio shows it: the actor by label, never by uid. */
export type StudioAuditEntry = {
  readonly id: number
  readonly at: string
  readonly actorKind: StudioActorKind
  readonly actorLabel: string
  readonly tokenId: string | null
  readonly action: StudioAuditAction
  readonly target: string
  readonly detail: StudioAuditDetail | null
}

/** The answer to starting a sign-in request. */
export type AgentLoginStart = {
  readonly loginId: string
  readonly deviceCode: string
  readonly userCode: string
  readonly verificationUrl: string
  readonly expiresAt: string
  readonly intervalMs: number
}

export const AGENT_LOGIN_STATUSES = ['pending', 'approved', 'denied', 'spent', 'expired'] as const
export type AgentLoginStatus = (typeof AGENT_LOGIN_STATUSES)[number]

/** A sign-in request, as the Agents page shows it. */
export type AgentLoginView = {
  readonly userCode: string
  readonly label: string
  readonly status: AgentLoginStatus
  readonly createdAt: string
  readonly expiresAt: string
}

/** A freshly minted or refreshed token pair: shown once, to the CLI. */
export type AgentTokenGrant = {
  readonly tokenId: string
  readonly label: string
  readonly accessToken: string
  readonly accessExpiresAt: string
  readonly refreshToken: string
  readonly refreshExpiresAt: string
}

/** An agent token, as the Agents page and `auth status` show it: never a secret or a hash. */
export type AgentTokenView = {
  readonly id: string
  readonly label: string
  readonly uidHash: string
  readonly createdAt: string
  readonly lastUsedAt: string | null
  readonly accessExpiresAt: string
  readonly refreshExpiresAt: string
  readonly revokedAt: string | null
}

/** `GET /access/api/me`: the caller as the studio sees it. */
export type AccessMe = {
  readonly actor: StudioActor
  readonly permissions: ReadonlyArray<Permission>
  readonly token: AgentTokenView | null
}

/** A person-only route refused to an agent. */
export const PERSON_ONLY_REFUSAL = {
  error: 'Only a person signed in to the studio can do this',
  code: 'personOnly',
} as const

/** A set taken out of rotation (testing or live) by an agent: refused, whatever its operator's role. */
export const ROTATION_EXIT_REFUSAL = {
  error: 'Only a person or the rating pipeline can take a set out of rotation; an agent cannot',
  code: 'rotationExitPersonOnly',
} as const
