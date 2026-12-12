import { describeValue, type DecodeFailure } from '../codec/Decoder'
import { Result } from '../patterns/Result'

/**
 * The identifier of a game: the domain knows that a game has an id, not which games exist
 * (docs/specs/008-game-platform/game-manifest.md). Membership is validated by the registry, where
 * `KnownGameId` is derived from the manifests.
 *
 * Branded, so a bare string or another identifier does not compile where a game id is expected.
 * `GameId.parse` is its one constructor; `defineGame` parses each manifest id once, so a game's code
 * reads its id from its manifest (docs/specs/003-system-architecture/monorepo.md#typescript-configuration).
 */
export type GameId = string & { readonly __brand: 'GameId' }

/** The longest game id accepted; the registered ids are short camel-case words. */
export const GAME_ID_MAX_LENGTH = 64

/** A letter, then letters, digits or hyphens: safe in a path, a key and a label. */
const GAME_ID_SHAPE = /^[A-Za-z][A-Za-z0-9-]*$/

const isGameId = <V>(value: V): value is V & GameId =>
  typeof value === 'string' && value.length <= GAME_ID_MAX_LENGTH && GAME_ID_SHAPE.test(value)

export const GameId = {
  /**
   * The game id in `value`, keeping a literal's type (`'chess' & GameId`) so the registry can derive
   * `KnownGameId`. A `Decoder<GameId>`, so it composes into `Codec.object` schemas.
   */
  parse: <const V>(value: V): Result<V & GameId, DecodeFailure> =>
    isGameId(value)
      ? Result.ok(value)
      : Result.fail({ message: `Expected a game id, got ${describeValue(value)}` }),
} as const

/**
 * A game's id, declared once in its core (`export const CHESS_GAME_ID = defineGameId('chess')`) and
 * used by every registration: its manifest, catalog entry, tutorial and content. Parses through
 * `GameId.parse` and keeps the literal (`'chess' & GameId`), so the registry derives `KnownGameId`;
 * a malformed literal is a programming error and throws as the module loads.
 */
export function defineGameId<const V extends string>(id: V): V & GameId {
  return Result.valueOrThrow(GameId.parse(id), `Game id "${id}"`)
}
