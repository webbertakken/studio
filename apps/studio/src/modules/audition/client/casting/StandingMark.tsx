/** Where a moment stands for the person: it waits, it is being cast, it is done, or it has nothing to hear yet. */
export type MomentStanding = 'waits' | 'cast' | 'done' | 'empty'

export const STANDING_WORDS: Readonly<Record<MomentStanding, string>> = {
  waits: 'waits for you',
  cast: 'being cast',
  done: 'done',
  empty: 'nothing to hear yet',
}

type Known = {
  readonly isSettled: boolean
  readonly isCast: boolean
  readonly hasSounds: boolean
}

export const standingOf = ({ isSettled, isCast, hasSounds }: Known): MomentStanding => {
  if (isSettled) return 'done'
  if (isCast) return 'cast'
  return hasSounds ? 'waits' : 'empty'
}

export const StandingMark = ({ standing }: { readonly standing: MomentStanding }) => (
  <svg
    className="standing-mark"
    data-standing={standing}
    viewBox="0 0 16 16"
    width="16"
    height="16"
    aria-hidden
  >
    <circle cx="8" cy="8" r="7.5" className="standing-ground" />
    {standing === 'done' ? <path d="M4.6 8.3l2.3 2.3 4.5-4.8" /> : null}
    {standing === 'waits' ? <circle cx="8" cy="8" r="3.2" className="standing-dot" /> : null}
    {standing === 'cast' ? <path d="M8 3.6a4.4 4.4 0 1 1-4.4 4.4" /> : null}
    {standing === 'empty' ? <path d="M5.2 8h5.6" /> : null}
  </svg>
)
