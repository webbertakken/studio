/**
 * How the studio verifies an operator's session through the API
 * (docs/specs/006-identity/better-auth-tracer.md#studio-sessions): the studio posts the token its
 * operator presented, as itself (`Authorization: Bearer <GAME_SYNC_TOKEN>`), and the API answers who
 * it is. Shared by the API, which answers, and the studio, which asks.
 */
import { Codec } from '../../fabric/codec/combinators'
import type { Decoder } from '../../fabric/codec/Decoder'
import { PlayerUid } from '../../fabric/player/PlayerUid'

/** `POST` here with `{ token }`. */
export const STUDIO_SESSION_PATH = '/api/auth/studio-session'

export type StudioSessionRequest = {
  /** The operator's bearer token: a better-auth session token (a Firebase ID token in the migration window). */
  readonly token: string
}

/** The operator a valid session names: always an account, never a guest. */
export type StudioSessionIdentity = {
  readonly uid: PlayerUid
  readonly name: string
  readonly email: string | null
  readonly picture: string | null
  /** How the operator signed in, in the platform's provider names (`google.com`, …). */
  readonly signInProvider: string
}

/** Why the API refused to name an operator. */
export const StudioSessionRefusals = {
  /** The caller is not the studio (no or a wrong `GAME_SYNC_TOKEN`): `401`. */
  notStudio: 'studio_access_required',
  /** The body names no token: `400`. */
  missingToken: 'missing_token',
  /** The token names nobody: unknown, expired, forged, or an agent token: `401`. */
  invalidSession: 'invalid_session',
  /** The token is a guest's: `403`. */
  guest: 'guest_session',
} as const

export const decodeStudioSessionIdentity: Decoder<StudioSessionIdentity> = Codec.object({
  uid: PlayerUid.parse,
  name: Codec.string,
  email: Codec.nullable(Codec.string),
  picture: Codec.nullable(Codec.string),
  signInProvider: Codec.string,
})
