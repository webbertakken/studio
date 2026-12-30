import { CircleAlert, Hourglass, Sparkles, Square, WifiOff } from 'lucide-react'
import type { ReactNode } from 'react'
import type { CastingLine } from '../../../../shared/casting/castingApi'
import type { JudgeSubject } from '../../../../shared/types/audioJudge'
import { handsFree } from '../handsFree'
import type { Asking } from './castingDesk'
import { CastingWords } from './castingWords'
import { SUBJECT_WORDS } from './subjectWords'

/** Where the casting of a moment stands, and what can be done about it (audition.md, A casting on the page). */

type BlockProps = {
  readonly kind: string
  readonly icon: ReactNode
  readonly title: string
  /** null where there is room for one line alone. */
  readonly says: string | null
  readonly children?: ReactNode
}

const Block = ({ kind, icon, title, says, children }: BlockProps) => (
  <div className="cast-state" data-kind={kind}>
    {icon}
    <p>
      <b>{title}</b>
      {says === null ? null : <span>{says}</span>}
    </p>
    {children ? <div className="cast-acts">{children}</div> : null}
  </div>
)

/** How much of a casting is behind it, 0 to 1. */
const partOf = ({ subject, secondsLeft }: CastingLine): number =>
  secondsLeft === null
    ? 0
    : Math.min(1, Math.max(0.02, 1 - secondsLeft / CastingWords.secondsWhole(subject)))

type RunningProps = {
  readonly line: CastingLine
  readonly mayChoose: boolean
  readonly asking: Asking | null
  readonly isCut: boolean
  readonly onStop: () => void
  /** Whether it stands beside what is read, and says in one line how far it is and what it costs. */
  readonly isBrief?: boolean
}

const Running = ({ line, mayChoose, asking, isCut, onStop, isBrief = false }: RunningProps) => {
  const { says, waits, secondsLeft, shortlist } = line
  const found = shortlist.length
  const left = secondsLeft === null ? null : CastingWords.about(secondsLeft)
  const good =
    found === 0
      ? 'The first good ones stand here as soon as they are heard.'
      : `${CastingWords.count(found, SUBJECT_WORDS[line.subject].one)} to hear already.`
  return (
    <>
      <span className="cast-line" aria-hidden>
        <i style={{ transform: `scaleX(${partOf(line)})` }} />
      </span>
      <Block
        kind={isCut ? 'cut' : waits === null ? 'runs' : 'waits'}
        icon={isCut ? <WifiOff aria-hidden /> : waits === null ? null : <Hourglass aria-hidden />}
        title={
          isCut
            ? 'No answer from the studio'
            : (waits ?? (isBrief && left !== null ? `${says}, ${left} left` : says))
        }
        says={
          isBrief
            ? null
            : isCut
              ? 'The casting goes on there. This page looks again by itself.'
              : `${left === null ? `${says}. ` : `${left.charAt(0).toUpperCase()}${left.slice(1)} left. `}${good} It goes on without this page.`
        }
      >
        {mayChoose ? (
          <button
            type="button"
            className="cast-button"
            disabled={asking !== null}
            {...handsFree}
            onClick={onStop}
          >
            <Square aria-hidden fill="currentColor" />
            {asking === 'stop'
              ? 'Stopping'
              : found === 0
                ? 'Stop'
                : `Stop, keep ${found === 1 ? 'this one' : `these ${found}`}`}
          </button>
        ) : null}
      </Block>
    </>
  )
}

type Props = Omit<RunningProps, 'line'> & {
  readonly subject: JudgeSubject
  readonly line: CastingLine | null
  /** How many the moment has from before any casting. */
  readonly before: number
  /** What the game still lacks to play the moment at all. */
  readonly lacks: string | undefined
  readonly hasJudge: boolean
  readonly onCast: () => void
  readonly onLeftOut: () => void
}

export const CastingFace = (props: Props) => {
  const { subject, line, mayChoose, asking, before, lacks, hasJudge, onCast, onLeftOut } = props
  const { isBrief = false } = props
  const cost = CastingWords.costOf(subject, 1, hasJudge)
  const { one, at, all, shows } = SUBJECT_WORDS[subject]
  const cast = (words: string) =>
    mayChoose ? (
      <button
        type="button"
        className="cast-button"
        data-primary
        disabled={asking !== null}
        {...handsFree}
        onClick={onCast}
      >
        <Sparkles aria-hidden /> {asking === 'cast' ? 'Asked' : words}{' '}
        <small>{isBrief ? `${cost.made}, ${cost.takes}` : cost.takes}</small>
      </button>
    ) : null

  if (line === null)
    return (
      <Block
        kind="offer"
        icon={null}
        title={before > 0 ? `This ${at} was never cast` : `No ${one}s here yet`}
        says={
          isBrief
            ? null
            : `${lacks === undefined ? '' : `The game waits for: ${lacks}. `}${
                hasJudge
                  ? `A casting makes ${cost.made}, has them listened to, and shows ${shows}.`
                  : `The studio has no judge for ${one}s yet: a casting makes ${cost.made} and shows the first ${all} that can be used, judged by nobody.`
              }`
        }
      >
        {cast(`Cast this ${at}`)}
      </Block>
    )
  if (!CastingWords.isOver(line)) return <Running {...props} line={line} />
  const outcome = CastingWords.outcomeOf(line)
  if (outcome === null) return null
  const isEmpty = line.shortlist.length === 0
  return (
    <Block
      kind={outcome.kind}
      icon={<CircleAlert aria-hidden />}
      title={outcome.title}
      says={outcome.says}
    >
      {outcome.kind === 'fewer' || outcome.kind === 'none' ? (
        <button type="button" className="cast-button" {...handsFree} onClick={onLeftOut}>
          Hear what was left out
        </button>
      ) : null}
      {outcome.kind === 'failed' || outcome.kind === 'stopped' || isEmpty
        ? cast('Cast it again')
        : null}
    </Block>
  )
}
