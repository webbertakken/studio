/**
 * FNV-1a, 32-bit: a small, stable, non-cryptographic hash (docs/specs/003-system-architecture/monorepo.md).
 *
 * The one hash behind every stable key, pseudonym and seed: the same input hashes the same on every
 * runtime, so a seed replays, a pseudonym correlates and a stored key still matches.
 */

/** The FNV-1a 32-bit offset basis: the hash of nothing. */
export const FNV1A_32_OFFSET_BASIS = 0x81_1c_9d_c5

const FNV1A_32_PRIME = 0x01_00_01_93

const utf8 = new TextEncoder()

/**
 * FNV-1a over the UTF-8 bytes of `text`, starting from `basis` rather than the offset basis: a
 * hash that continues another, or one salted with a state.
 */
export function fnv1a32From(basis: number, text: string): number {
  let hash = basis
  for (const byte of utf8.encode(text)) hash = Math.imul(hash ^ byte, FNV1A_32_PRIME)
  return hash >>> 0
}

/** FNV-1a over the UTF-8 bytes of `text`, as an unsigned 32-bit integer. */
export const fnv1a32 = (text: string): number => fnv1a32From(FNV1A_32_OFFSET_BASIS, text)

/** {@link fnv1a32} as eight lowercase hex digits. */
export const fnv1a32Hex = (text: string): string => fnv1a32(text).toString(16).padStart(8, '0')

/**
 * FNV-1a over whole 32-bit words rather than bytes, one step a word: folds numbers (a seed, a
 * purpose, a ply) into one well-spread 32-bit seed.
 */
export const fnv1a32Words = (words: ReadonlyArray<number>): number =>
  words.reduce<number>(
    (hash, word) => Math.imul(hash ^ word, FNV1A_32_PRIME) >>> 0,
    FNV1A_32_OFFSET_BASIS,
  )
