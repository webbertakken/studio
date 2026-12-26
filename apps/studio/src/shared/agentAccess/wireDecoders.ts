/**
 * The agent access wire contract read at its boundaries: the dashboard and the CLI decode what the
 * studio answers, and the studio decodes the status notes it stored. An actor kind or audit action
 * newer than the reader knows drops its entry rather than failing the read.
 */

import { Codec, Tolerant, type Decoder, PlayerUid } from '../kernel'
import { CONTENT_SET_STATUSES } from '../kernel'
import { roles } from '../roles'
import { STUDIO_ACTOR_KINDS } from './StudioActor'
import {
  AGENT_LOGIN_STATUSES,
  STUDIO_AUDIT_ACTIONS,
  type AccessMe,
  type AgentLoginStart,
  type AgentLoginView,
  type AgentTokenGrant,
  type AgentTokenView,
  type StudioAuditEntry,
  type StudioStatusNote,
} from './wire'

const status = Codec.oneOf(CONTENT_SET_STATUSES)
const actorKind = Codec.growable(STUDIO_ACTOR_KINDS)
const nullableString = Codec.nullable(Codec.string)

/** A content set's latest status change, as stored on the set and as the studio answers it. */
export const decodeStudioStatusNote: Decoder<StudioStatusNote> = Codec.object({
  from: status,
  to: status,
  reason: nullableString,
  actorKind: Codec.oneOf(STUDIO_ACTOR_KINDS),
  actorLabel: Codec.string,
  at: Codec.string,
})

const auditEntry: Decoder<StudioAuditEntry> = Codec.object({
  id: Codec.number,
  at: Codec.string,
  actorKind,
  actorLabel: Codec.string,
  tokenId: nullableString,
  action: Codec.growable(STUDIO_AUDIT_ACTIONS),
  target: Codec.string,
  detail: Codec.nullable(
    Codec.record(Codec.union(Codec.string, Codec.number, Codec.boolean, Codec.literal(null))),
  ),
})

/** `{ entries }`: a page of audit entries; one this build cannot name is dropped. */
export const decodeStudioAuditEntries: Decoder<{ entries: StudioAuditEntry[] }> = Codec.object({
  entries: Tolerant.list(auditEntry, 'studio audit entry'),
})

/** The answer to starting a sign-in request. */
export const decodeAgentLoginStart: Decoder<AgentLoginStart> = Codec.object({
  loginId: Codec.string,
  deviceCode: Codec.string,
  userCode: Codec.string,
  verificationUrl: Codec.string,
  expiresAt: Codec.string,
  intervalMs: Codec.number,
})

/** A sign-in request, as the Agents page shows it. */
export const decodeAgentLoginView: Decoder<AgentLoginView> = Codec.object({
  userCode: Codec.string,
  label: Codec.string,
  askedFrom: nullableString,
  status: Codec.oneOf(AGENT_LOGIN_STATUSES),
  createdAt: Codec.string,
  expiresAt: Codec.string,
})

/** A freshly minted or refreshed token pair. */
export const decodeAgentTokenGrant: Decoder<AgentTokenGrant> = Codec.object({
  tokenId: Codec.string,
  label: Codec.string,
  accessToken: Codec.string,
  accessExpiresAt: Codec.string,
  refreshToken: Codec.string,
  refreshExpiresAt: Codec.string,
})

/** An agent token, as the Agents page and `auth status` show it. */
export const decodeAgentTokenView: Decoder<AgentTokenView> = Codec.object({
  id: Codec.string,
  label: Codec.string,
  uidHash: Codec.string,
  createdAt: Codec.string,
  lastUsedAt: nullableString,
  accessExpiresAt: Codec.string,
  refreshExpiresAt: Codec.string,
  revokedAt: nullableString,
})

/** `GET /api/v1/agents/me`: the caller as the studio sees it. */
export const decodeAccessMe: Decoder<AccessMe> = Codec.object({
  actor: Codec.object({
    kind: actorKind,
    uid: PlayerUid.parse,
    label: Codec.string,
    tokenId: nullableString,
  }),
  role: Codec.oneOf(roles),
  token: Codec.nullable(decodeAgentTokenView),
})
