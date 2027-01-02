/**
 * The agent access wire contract read at its boundaries: the dashboard and the CLI decode what the
 * studio answers.
 */

import { Codec, type Decoder, PlayerUid } from '../kernel'
import { roles } from '../roles'
import { STUDIO_ACTOR_KINDS } from './StudioActor'
import {
  AGENT_LOGIN_STATUSES,
  type AccessMe,
  type AgentLoginStart,
  type AgentLoginView,
  type AgentTokenGrant,
  type AgentTokenView,
} from './wire'

const actorKind = Codec.growable(STUDIO_ACTOR_KINDS)
const nullableString = Codec.nullable(Codec.string)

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
