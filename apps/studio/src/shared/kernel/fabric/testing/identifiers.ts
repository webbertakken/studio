/**
 * Test builders for the branded identifiers: a test spells a literal and gets the brand, through the
 * same `parse` production uses, so a fixture can never hold a value production would refuse
 * (docs/specs/003-system-architecture/monorepo.md#typescript-configuration).
 */
import type { DecodeFailure } from '../codec/Decoder'
import { GameId } from '../gameCatalog/GameId'
import { Result } from '../patterns/Result'
import { PlayerUid } from '../player/PlayerUid'

const built = <T>(builder: string, value: string, result: Result<T, DecodeFailure>): T =>
  Result.valueOrThrow(result, `${builder}(${JSON.stringify(value)})`)

/** A player uid for a test: `aPlayerUid('alice')`. */
export const aPlayerUid = (value: string): PlayerUid =>
  built('aPlayerUid', value, PlayerUid.parse(value))

/** Player uids for a test, in order: `aPlayerUids('alice', 'bob')`. */
export const aPlayerUids = (...values: ReadonlyArray<string>): PlayerUid[] => values.map(aPlayerUid)

/** A game id for a test, kept literal: `aGameId('chess')` is `'chess' & GameId`. */
export const aGameId = <const V extends string>(value: V): V & GameId =>
  built('aGameId', value, GameId.parse(value))

/**
 * `base` with fields as a caller whose types were erased could send them: an empty uid, a number
 * for a game id. For the runtime defences that check what the types already promise.
 */
export const withErasedFields = <T extends object>(
  base: T,
  fields: Record<string, unknown>,
): T => ({
  ...base,
  ...fields,
})
