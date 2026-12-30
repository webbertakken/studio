import type { JudgeSubject } from '../../../../shared/types/audioJudge'
import { SUBJECT_WORDS } from './subjectWords'
import type { Fit } from './theTen'

/** How well a sound fits its moment, or a song its place, beside the others that were found with it, as a shape and in words; never whether it is good. */

export const fitWordsOf = (subject: JudgeSubject): Readonly<Record<Fit, string>> => {
  const { at } = SUBJECT_WORDS[subject]
  return {
    best: `Among those that fit the ${at} best`,
    well: `Fits the ${at}, not the closest of these`,
    least: `Among those that fit the ${at} least`,
    fits: `Fits the ${at}`,
    misses: `Misses something the ${at} asks for`,
  }
}

export const FitMark = ({ fit }: { readonly fit: Fit }) => (
  <svg className="fit-mark" viewBox="0 0 12 12" width="12" height="12" aria-hidden>
    <circle
      cx="6"
      cy="6"
      r="4.75"
      fill={fit === 'best' || fit === 'fits' ? 'currentColor' : 'none'}
      stroke="currentColor"
      strokeWidth="1.5"
    />
    {fit === 'well' ? <path d="M6 1.25a4.75 4.75 0 0 1 0 9.5z" fill="currentColor" /> : null}
  </svg>
)
