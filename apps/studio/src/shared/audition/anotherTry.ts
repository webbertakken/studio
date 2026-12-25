/**
 * How the same words are made again (docs/specs/010-audition/audition.md, Sounds): begun from the sound in hand, which
 * is changed the more the farther the slider stands, or at its end from the words alone.
 */

/** The least the model changes a sound: at 0 it would answer the sound itself. */
const LEAST = 0.05

/** How much of the sound they begin from is made anew, above 0 to 1; null when they begin from the words alone. */
const denoiseOf = (far: number): number | null => (far >= 1 ? null : Math.max(LEAST, far))

/** What the end of the slider is called; null for every place before it, which is only farther or nearer. */
const nameOf = (far: number): string | null =>
  denoiseOf(far) === null ? 'from the words alone' : null

export const AnotherTry = { denoiseOf, nameOf } as const
