/** `length` random bytes: the seam a host, a code or a token draws through, so a test can script it. */
export type Entropy = (length: number) => Uint8Array

/**
 * `length` bytes from the platform's CSPRNG: the entropy a production host hands the room machine,
 * and the one place a file reads `crypto.getRandomValues` for bytes (a dialect gate keeps it so).
 */
export const cryptoEntropy = (length: number): Uint8Array<ArrayBuffer> =>
  crypto.getRandomValues(new Uint8Array(length))
