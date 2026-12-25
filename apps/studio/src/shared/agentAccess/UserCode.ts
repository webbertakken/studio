/**
 * The user code of a sign-in request, or of a computer's request to join: what the operator compares
 * and approves. Eight consonants (no vowels, so no words), shown as `XXXX-XXXX`.
 */

import { cryptoEntropy, sha256Hex } from '../kernel'

export const USER_CODE_ALPHABET = 'BCDFGHJKLMNPQRSTVWXZ'
const USER_CODE_LENGTH = 8
const HALF = USER_CODE_LENGTH / 2

const hyphenate = (letters: string): string => `${letters.slice(0, HALF)}-${letters.slice(HALF)}`

/** The code eight bytes spell. 256 is not a multiple of 20, so a little bias remains; it is compared, never guessed. */
const spell = (bytes: readonly number[]): string =>
  hyphenate(bytes.map((byte) => USER_CODE_ALPHABET[byte % USER_CODE_ALPHABET.length]).join(''))

export const UserCode = {
  /** A fresh user code. */
  generate: (): string => spell([...cryptoEntropy(USER_CODE_LENGTH)]),

  /**
   * The code of a request both ends know by its id (worker-pool.md, Joining the pool): the first eight bytes of the
   * id's SHA-256. The studio-worker reads it from the same id by the same rule.
   */
  of: async (id: string): Promise<string> => {
    const hash = await sha256Hex(id)
    return spell(
      Array.from({ length: USER_CODE_LENGTH }, (_, index) =>
        Number.parseInt(hash.slice(index * 2, index * 2 + 2), 16),
      ),
    )
  },

  /** A typed user code in its canonical form, or null when it cannot be one. */
  normalise: (input: string): string | null => {
    const letters = input.toUpperCase().replaceAll(/[\s-]/g, '')
    if (letters.length !== USER_CODE_LENGTH) return null
    if (!new RegExp(`^[${USER_CODE_ALPHABET}]+$`).test(letters)) return null
    return hyphenate(letters)
  },
} as const
