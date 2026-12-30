import { Sparkles, Square } from 'lucide-react'
import type { ReactNode } from 'react'
import type { JudgeSubject } from '../../../../shared/types/audioJudge'
import { handsFree } from '../handsFree'
import type { Asking } from './castingDesk'
import { CastingWords } from './castingWords'
import { type MomentStanding, StandingMark } from './StandingMark'
import { SUBJECT_WORDS } from './subjectWords'

/** Where the person is in the game, how many moments wait, are being cast and are done, and casting all that are open. */

type Props = {
  readonly subject: JudgeSubject
  readonly place: number
  readonly standings: readonly MomentStanding[]
  /** The open moments that no casting found anything for, and that are not being cast. */
  readonly uncast: number
  readonly mayChoose: boolean
  /** Whether anybody would judge what is cast: hours of takes that nobody heard are not offered. */
  readonly hasJudge: boolean
  readonly asking: Asking | null
  readonly onCastAll: () => void
  readonly onStopAll: () => void
}

const Count = (props: { readonly standing: MomentStanding; readonly children: ReactNode }) => (
  <p>
    <StandingMark standing={props.standing} />
    <span>{props.children}</span>
  </p>
)

export const MomentSum = (props: Props) => {
  const { subject, place, standings, uncast, mayChoose, hasJudge, asking, onCastAll, onStopAll } =
    props
  const count = (standing: MomentStanding) => standings.filter((one) => one === standing).length
  const [waits, cast, done, empty] = [count('waits'), count('cast'), count('done'), count('empty')]
  const cost = CastingWords.costOf(subject, uncast)
  const { one, at } = SUBJECT_WORDS[subject]
  return (
    <section className="moment-sum" aria-label="How far the game is">
      <b>
        {place} of {standings.length}
      </b>
      <Count standing="waits">
        {waits} {waits === 1 ? 'waits' : 'wait'} <i>for you</i>
      </Count>
      {cast === 0 ? null : (
        <Count standing="cast">
          {cast} <i>being</i> cast
        </Count>
      )}
      <Count standing="done">{done} done</Count>
      {empty === 0 ? null : <Count standing="empty">{empty} empty</Count>}
      {mayChoose && uncast > 1 && !hasJudge ? (
        <p>
          No judge for {one}s is chosen yet, so casting all {uncast} is not offered.
        </p>
      ) : null}
      {mayChoose && uncast > 1 && hasJudge ? (
        <button
          type="button"
          className="cast-button"
          disabled={asking !== null}
          {...handsFree}
          onClick={onCastAll}
        >
          <Sparkles aria-hidden />{' '}
          {asking === 'open' ? (
            'Asked'
          ) : (
            <span>
              Cast {uncast} open <i>{at}s</i>
            </span>
          )}{' '}
          <small>
            <span>{cost.made},</span> {cost.takes}
          </small>
        </button>
      ) : null}
      {mayChoose && cast > 1 ? (
        <button
          type="button"
          className="cast-button"
          disabled={asking !== null}
          {...handsFree}
          onClick={onStopAll}
        >
          <Square aria-hidden fill="currentColor" />{' '}
          {asking === 'stop' ? 'Stopping' : `Stop all ${cast}`}
        </button>
      ) : null}
    </section>
  )
}
