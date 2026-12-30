import { Check, Plus } from 'lucide-react'
import { handsFree } from '../handsFree'
import type { LeftPass, LeftTake } from './leftOut'
import { Panel } from './Panel'

/** Every take of a casting that is not among its ten, by pass and by idea, each to hear and to bring back. */

const NTH = ['First', 'Second', 'Third'] as const

type Props = {
  /** null while it is fetched. */
  readonly passes: readonly LeftPass[] | null
  readonly listed: number
  /** Whether fetching it failed. */
  readonly isMissing: boolean
  readonly hand: string | null
  readonly back: readonly string[]
  readonly mayChoose: boolean
  readonly isAsking: boolean
  readonly onHear: (take: LeftTake) => void
  readonly onRescue: (take: LeftTake) => void
  readonly onAgain: () => void
  readonly onClose: () => void
}

type TakeProps = Pick<Props, 'hand' | 'back' | 'mayChoose' | 'isAsking' | 'onHear' | 'onRescue'> & {
  readonly take: LeftTake
}

const Take = ({ take, hand, back, mayChoose, isAsking, onHear, onRescue }: TakeProps) => {
  const isBack = back.includes(take.file)
  return (
    <li data-hand={hand === take.file || undefined}>
      <button type="button" className="left-play" {...handsFree} onClick={() => onHear(take)}>
        <b>{take.name}</b> <span>{isBack ? 'brought back' : take.why}</span>
      </button>
      {!mayChoose ? null : isBack ? (
        <Check aria-hidden />
      ) : (
        <button
          type="button"
          className="cast-icon"
          aria-label={`Bring ${take.name} back`}
          title="Bring it back"
          disabled={isAsking}
          {...handsFree}
          onClick={() => onRescue(take)}
        >
          <Plus aria-hidden />
        </button>
      )}
    </li>
  )
}

export const LeftOutPanel = (props: Props) => {
  const { passes, listed, isMissing, onAgain, onClose } = props
  const heard = passes?.reduce((sum, one) => sum + one.heard, 0) ?? 0
  return (
    <Panel
      title={passes === null ? 'Where these came from' : `${heard} heard, ${listed} shown`}
      note={passes === null ? undefined : 'Press one to hear it'}
      onClose={onClose}
    >
      {passes === null ? (
        <p className="cast-quiet">
          {isMissing ? (
            <>
              This could not be fetched.{' '}
              <button type="button" className="cast-link" onClick={onAgain}>
                Fetch it again
              </button>
            </>
          ) : (
            'Fetching every take of it.'
          )}
        </p>
      ) : (
        <ol className="left-passes">
          {passes.map((pass, index) => (
            <li key={index}>
              <h4>
                {NTH[index] ?? 'Last'} pass{' '}
                <small>
                  {pass.made} made, {pass.heard} heard
                </small>
              </h4>
              {pass.ideas.map((idea) => (
                <div key={idea.id} className="left-idea">
                  <h5>
                    {idea.name}
                    <small>
                      {idea.from === null ? '' : `from “${idea.from}”, `}
                      {idea.listed} shown
                      {idea.unheard.length === 0 ? '' : `, unusable: ${idea.unheard.join(', ')}`}
                    </small>
                  </h5>
                  <ul>
                    {idea.takes.map((take) => (
                      <Take key={take.id} {...props} take={take} />
                    ))}
                  </ul>
                </div>
              ))}
            </li>
          ))}
        </ol>
      )}
    </Panel>
  )
}
