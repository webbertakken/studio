/**
 * The user code of a sign-in request: what the operator compares and approves. Eight consonants
 * (no vowels, so no words), shown as `XXXX-XXXX`.
 */

import { cryptoEntropy } from '../kernel'

export const USER_CODE_ALPHABET = 'BCDFGHJKLMNPQRSTVWXZ'
const USER_CODE_LENGTH = 8
const HALF = USER_CODE_LENGTH / 2

const hyphenate = (letters: string): string => `${letters.slice(0, HALF)}-${letters.slice(HALF)}`

export const UserCode = {
  /** A fresh user code. */
  generate: (): string => {
    const bytes = cryptoEntropy(USER_CODE_LENGTH)
    // 256 is not a multiple of 20, so a little bias remains; the code is compared, never guessed.
    const letters = [...bytes].map((byte) => USER_CODE_ALPHABET[byte % USER_CODE_ALPHABET.length])
    return hyphenate(letters.join(''))
  },

  /** A typed user code in its canonical form, or null when it cannot be one. */
  normalise: (input: string): string | null => {
    const letters = input.toUpperCase().replaceAll(/[\s-]/g, '')
    if (letters.length !== USER_CODE_LENGTH) return null
    if (!new RegExp(`^[${USER_CODE_ALPHABET}]+$`).test(letters)) return null
    return hyphenate(letters)
  },
} as const
