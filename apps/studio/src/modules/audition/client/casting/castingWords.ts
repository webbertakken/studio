import { type CastingLine, CastingWords as Work } from '../../../../shared/casting/castingApi'
import { CASTING_PLANS } from '../../../../shared/casting/castingPlan'
import { CastingVerdict } from '../../../../shared/casting/castingVerdict'
import { CastingWork } from '../../../../shared/casting/castingWork'

/** What the page says of castings, in plain words (docs/specs/010-audition/audition.md, A casting on the page). */

const MINUTE = 60
const HOUR = 60 * MINUTE

const halves = (value: number): string => {
  const [whole, half] = [Math.floor(value), value % 1 !== 0]
  return `${whole}${half ? '½' : ''}`
}

/** "about 9 minutes": no page knows it closer. */
const about = (seconds: number): string => {
  if (seconds < 50) return 'less than a minute'
  if (seconds < 1.5 * MINUTE) return 'about a minute'
  if (seconds < 1.5 * HOUR) return `about ${Math.round(seconds / MINUTE)} minutes`
  return `about ${halves(Math.round((2 * seconds) / HOUR) / 2)} hours`
}

const count = (many: number, one: string): string => `${many} ${one}${many === 1 ? '' : 's'}`

/** About how long a whole casting takes that has not begun, in seconds. */
const SECONDS_WHOLE =
  Work.secondsLeft({
    subject: 'sound',
    state: 'writing',
    work: CastingWork.none,
    result: CastingVerdict.none,
    why: null,
  }) ?? 0

const { ideas: IDEAS, tries: TRIES, goOnEach, seconds: SECONDS } = CASTING_PLANS.sound
const FIRST_PASS = IDEAS * (TRIES[0] ?? 0)
/** The sounds of its first and its second pass; most castings have no third. */
const SOUNDS = FIRST_PASS + 2 * goOnEach * (TRIES[1] ?? 0)

/**
 * What casting so many moments costs: one after the other, as one machine makes them. Without a judge a casting ends
 * after its first pass, as nobody says what to make of it.
 */
const costOf = (
  moments: number,
  hasJudge = true,
): { readonly sounds: number; readonly takes: string } => ({
  sounds: moments * (hasJudge ? SOUNDS : FIRST_PASS),
  takes: about(moments * (hasJudge ? SECONDS_WHOLE : SECONDS.writing + FIRST_PASS * SECONDS.take)),
})

const isOver = ({ state }: Pick<CastingLine, 'state'>): boolean =>
  state === 'done' || state === 'stopped' || state === 'failed'

/** What came of a casting that did not simply find ten, and what a person may make of it. */
export type Outcome = {
  readonly kind: 'fewer' | 'none' | 'unjudged' | 'stopped' | 'failed'
  readonly title: string
  readonly says: string
}

/** null while it runs, and when ten good ones stand there. */
const outcomeOf = (line: CastingLine): Outcome | null => {
  if (!isOver(line)) return null
  const { state, why, shortlist, made, good } = line
  const found = shortlist.length
  if (state === 'failed') return { kind: 'failed', title: 'This casting failed', says: why ?? '' }
  if (state === 'stopped')
    return {
      kind: 'stopped',
      title: 'It was stopped',
      says: found === 0 ? 'Nothing was found by then.' : `It had found ${found} by then.`,
    }
  if (good === null)
    return {
      kind: 'unjudged',
      title: 'Nobody judged these',
      says: `${why === null ? '' : `${why} `}They stand in the order they were made. Your ear alone decides.`,
    }
  if (found === 0)
    return {
      kind: 'none',
      title: 'None was good enough',
      says: `The judge heard ${count(made, 'sound')}. Say what you want in other words, or hear what was left out.`,
    }
  if (found < 10)
    return {
      kind: 'fewer',
      title: `${count(found, 'sound')} fitted, not ten`,
      says: `The judge heard ${made}. The others fit less, or are too like these.`,
    }
  return null
}

/** What a screen reader is told as it changes: where a casting stands, never each sound that is made. */
const newsOf = (line: CastingLine | null, before: number): string => {
  if (line === null)
    return before === 0 ? 'nothing to hear yet' : `${count(before, 'sound')} to hear`
  const found =
    line.shortlist.length === 0 ? '' : `, ${count(line.shortlist.length, 'sound')} to hear`
  if (!isOver(line)) return `${line.waits ?? 'being cast'}${found}`
  return `${outcomeOf(line)?.title ?? 'cast'}${found}`
}

export const CastingWords = {
  newsOf,
  secondsWhole: SECONDS_WHOLE,
  about,
  count,
  costOf,
  outcomeOf,
  isOver,
} as const
