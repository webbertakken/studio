import { describeValue, type DecodeFailure } from '../codec/Decoder'
import { Result } from '../patterns/Result'

/**
 * The stable identifier of a player or virtual player across rooms and games: an account uid, a
 * guest uid or a virtual player's `vp-` uid.
 *
 * Branded, so a bare string or another identifier (a `RoomCode`, a `GameId`) does not compile where
 * a uid is expected; it still reads as a string anywhere. `PlayerUid.parse` is its one constructor,
 * called at trust boundaries: wire decoders, storage reads, auth and session, test builders
 * (docs/specs/003-system-architecture/monorepo.md#typescript-configuration).
 */
export type PlayerUid = string & { readonly __brand: 'PlayerUid' }

/** The longest uid accepted; account uids are 28 or 32 characters, `vp-` uids carry a name. */
export const PLAYER_UID_MAX_LENGTH = 128

/** Whitespace and control characters never occur in a uid; their presence means a corrupt value. */
const FORBIDDEN_UID_CHARACTER = /[\s\p{Cc}]/u

const isPlayerUid = (value: string): value is PlayerUid =>
  value.length > 0 && value.length <= PLAYER_UID_MAX_LENGTH && !FORBIDDEN_UID_CHARACTER.test(value)

export const PlayerUid = {
  /**
   * The uid in `value`: a string of 1 to {@link PLAYER_UID_MAX_LENGTH} characters with no whitespace
   * or control character. A `Decoder<PlayerUid>`, so it composes into `Codec.object` schemas.
   */
  parse: (value: unknown): Result<PlayerUid, DecodeFailure> => {
    if (typeof value !== 'string') {
      return Result.fail({ message: `Expected a player uid, got ${describeValue(value)}` })
    }
    return isPlayerUid(value)
      ? Result.ok(value)
      : Result.fail({ message: `Not a player uid (${value.length} characters)` })
  },
} as const

/**
 * The shape of a player's uid, for the places that must recognise one in free text or a path
 * (log redaction, a bug report's route). better-auth mints 32 letters and digits; a player imported
 * from Firebase keeps the 28 letters and digits Firebase gave them
 * (docs/specs/006-identity/better-auth-tracer.md#keeping-firebase-users). 32 lowercase hexadecimal
 * characters are never a uid: they are a Cloudflare namespace, account or zone id, or a Sentry event
 * id (docs/specs/013-telemetry/telemetry-channels.md, #3401).
 */
export const PLAYER_UID_SOURCE = '(?![0-9a-f]{32}(?![A-Za-z0-9]))[A-Za-z0-9]{32}|[A-Za-z0-9]{28}'

/** A whole value that is a uid. */
export const PLAYER_UID = new RegExp(`^(?:${PLAYER_UID_SOURCE})$`)

/** Every uid in a text, not part of a longer token (a Durable Object id, a hash). */
export const playerUidsIn = (): RegExp =>
  new RegExp(`(?<![A-Za-z0-9])(?:${PLAYER_UID_SOURCE})(?![A-Za-z0-9])`, 'g')
