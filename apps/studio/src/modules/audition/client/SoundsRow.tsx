import { Check, X } from 'lucide-react'
import type { ChosenSound } from '../../../shared/audition/auditionApi'
import type { Moment } from '../../../shared/audition/cueSheet'
import { handsFree } from './handsFree'
import { MomentWords } from './momentWords'
import { MoreSounds } from './MoreSounds'
import { Pads, type PadsProps } from './Pads'
import type { SoundMaker } from './soundMaker'
import type { SoundsDesk } from './soundsDesk'

/** What may be heard at a moment: the thirty, what is in its pool, and more like the sound in hand. */

const THIRTY = Array.from({ length: 30 }, (_, index) => index)

const NotMadeYet = ({ waits }: { readonly waits: string | undefined }) => (
  <div className="thirty" data-waiting>
    {THIRTY.map((index) => (
      <span key={index} className="pad-ghost" aria-hidden />
    ))}
    <p>
      <b>No sounds here yet</b>
      <span>{waits === undefined ? 'They are made before you come.' : `Waits for: ${waits}`}</span>
    </p>
  </div>
)

type PoolProps = {
  readonly choice: ChosenSound
  readonly wish: number
  readonly mayChoose: boolean
  readonly desk: SoundsDesk
}

const Pool = ({ choice, wish, mayChoose, desk }: PoolProps) => (
  <div className="pool" data-done={choice.settled || undefined}>
    <p className="side-word">
      <b>In the game</b>
      <span>{MomentWords.poolOf(choice.pool.length, wish)}</span>
    </p>
    <div className="pool-sounds">
      {choice.pool.length === 0 ? (
        <span className="pool-none">
          Nothing yet. <kbd>V</kbd> puts what you hear in.
        </span>
      ) : null}
      {choice.pool.map((member) => (
        <span key={member.id} className="pool-sound">
          <button type="button" {...handsFree} onClick={() => desk.hear(member)}>
            <Check aria-hidden />
            {member.name}
          </button>
          {mayChoose ? (
            <button
              type="button"
              className="pool-out"
              aria-label={`Take ${member.name} out`}
              {...handsFree}
              onClick={() => desk.takeOut(member.id)}
            >
              <X aria-hidden />
            </button>
          ) : null}
        </span>
      ))}
    </div>
  </div>
)

type Props = Pick<PadsProps, 'desk' | 'known' | 'mayChoose'> & {
  readonly moment: Moment
  readonly maker: SoundMaker
  readonly learn: (files: readonly string[]) => void
}

export const SoundsRow = ({ desk, known, mayChoose, moment, maker, learn }: Props) => {
  const sounds = desk.thirty()
  return (
    <>
      <div className="row-matter">
        {sounds.length === 0 ? (
          <NotMadeYet waits={moment.waits} />
        ) : (
          <div className="thirty">
            <Pads desk={desk} sounds={sounds} known={known} mayChoose={mayChoose} labels />
          </div>
        )}
      </div>
      {sounds.length === 0 ? null : (
        <div className="row-under">
          <Pool
            choice={desk.choiceAt(moment.id)}
            wish={moment.sound?.pool ?? 1}
            mayChoose={mayChoose}
            desk={desk}
          />
          {mayChoose ? <MoreSounds desk={desk} known={known} maker={maker} learn={learn} /> : null}
        </div>
      )}
    </>
  )
}
