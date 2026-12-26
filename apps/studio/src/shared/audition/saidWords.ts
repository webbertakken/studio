import type { CueSheet, Moment } from './cueSheet'

/** What a hosted voice is sent for a line, and who says it (docs/specs/010-audition/audition.md, Money). */

/** The voice of a moment: the one it names, or the first of the sheet. */
const voiceOf = (
  { voices }: Pick<CueSheet, 'voices'>,
  { narration }: Pick<Moment, 'narration'>,
): CueSheet['voices'][number] | undefined =>
  narration?.voice === undefined ? voices[0] : voices.find((one) => one.id === narration.voice)

/** The words as they are sent: the direction for the voice first, which nobody is ever shown. */
const of = ({ narration }: Pick<Moment, 'narration'>, words: string): string =>
  narration?.direction === undefined ? words : `${narration.direction} ${words}`

export const SaidWords = { voiceOf, of } as const
