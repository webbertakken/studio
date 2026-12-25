import type { SoundRow } from '../../../shared/audition/soundChoice'

/** The rows of ten that were made from a sound (docs/specs/010-audition/audition.md, Sounds): the latest stands first. */

/** Each row once, the latest first; of rows that do not say when they came, the last that is given. */
const latestFirst = <Row extends Pick<SoundRow, 'id' | 'at'>>(rows: readonly Row[]): Row[] =>
  [...new Map(rows.map((row) => [row.id, row])).values()]
    .toReversed()
    .toSorted((one, other) => (other.at ?? 0) - (one.at ?? 0))

export const SoundRows = { latestFirst } as const
