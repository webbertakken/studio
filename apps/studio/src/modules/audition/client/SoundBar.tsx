import {
  ArrowRight,
  Check,
  History,
  Pause,
  Play,
  Plus,
  SkipBack,
  SkipForward,
  Undo2,
  X,
} from 'lucide-react'
import type { ReactNode } from 'react'
import type { ChosenSound } from '../../../shared/audition/auditionApi'
import { STRETCH } from '../../../shared/audition/soundChoice'
import { handsFree } from './handsFree'
import type { Command } from './keys'
import { MomentWords } from './momentWords'
import type { Bend, DeskState, SoundsDesk } from './soundsDesk'

/** The bar at the foot: what is in the game, how the sound in hand is bent, and what can be done now with its key. */

const COMMAND = {
  back: { label: 'Back', key: 'Z', icon: <SkipBack aria-hidden />, onlyDesk: true },
  all: { label: 'Play all', key: 'Space', icon: <Play aria-hidden /> },
  on: { label: 'On', key: 'X', icon: <SkipForward aria-hidden />, onlyDesk: true },
  today: { label: 'Today’s', key: 'C', icon: <History aria-hidden /> },
  pool: { label: 'Keep', key: 'V', icon: <Plus aria-hidden /> },
  settle: {
    label: (
      <>
        Next<i> moment</i>
      </>
    ),
    key: 'Enter',
    icon: <ArrowRight aria-hidden />,
  },
  undo: { label: 'Undo', key: '⌫', icon: <Undo2 aria-hidden /> },
} as const satisfies Partial<
  Record<Command, { label: ReactNode; key: string; icon: ReactNode; onlyDesk?: boolean }>
>
type Shown = keyof typeof COMMAND
/** Those that are always seen stand together; what a sound in hand brings comes before them, undoing after. */
const LISTENING: readonly Shown[] = ['today', 'back', 'on', 'all']
const CHOOSING: readonly Shown[] = ['pool', 'settle', 'undo']
const OF_HAND: ReadonlySet<Shown> = new Set(['today', 'back', 'on'])

type SlideProps = {
  readonly label: string
  readonly value: number
  readonly range: readonly [least: number, most: number, step: number]
  readonly words: string
  readonly isShut: boolean
  readonly onSlide: (value: number) => void
}

const Slide = ({ label, value, range: [min, max, step], words, isShut, onSlide }: SlideProps) => (
  <label className="slide">
    <span>{label}</span>
    <input
      type="range"
      min={min}
      max={max}
      step={step}
      value={value}
      disabled={isShut}
      aria-valuetext={words}
      onChange={(event) => onSlide(Number(event.target.value))}
    />
    <output>{words}</output>
  </label>
)

const decibelsOf = (gain: number): number => Math.round(20 * Math.log10(gain))
const gainOf = (decibels: number): number => 10 ** (decibels / 20)

type SlidesProps = {
  readonly hand: DeskState['hand']
  readonly onBend: (change: Partial<Bend>) => void
}

/** Pitch, length and loudness of the sound in hand. */
export const Slides = ({ hand, onBend }: SlidesProps) => {
  const [semitones, stretch, decibels] = [
    hand?.semitones ?? 0,
    hand?.stretch ?? 1,
    decibelsOf(hand?.gain ?? 1),
  ]
  return (
    <div className="slides">
      <Slide
        label="Pitch"
        value={semitones}
        range={[-12, 12, 1]}
        words={MomentWords.pitch(semitones)}
        isShut={hand === null}
        onSlide={(value) => onBend({ semitones: value })}
      />
      <Slide
        label="Length"
        value={stretch}
        range={[STRETCH.least, STRETCH.most, 0.05]}
        words={MomentWords.length(stretch)}
        isShut={hand === null}
        onSlide={(value) => onBend({ stretch: value })}
      />
      <Slide
        label="Loudness"
        value={decibels}
        range={[-12, 6, 1]}
        words={MomentWords.loudness(decibels)}
        isShut={hand === null}
        onSlide={(value) => onBend({ gain: gainOf(value) })}
      />
    </div>
  )
}

type PoolProps = {
  readonly choice: ChosenSound
  readonly wish: number
  readonly mayChoose: boolean
  readonly desk: Pick<SoundsDesk, 'hear' | 'takeOut'>
}

/** The sounds the game plays at the moment, each to hear and with a way out. */
export const Pool = ({ choice, wish, mayChoose, desk }: PoolProps) => (
  <section className="pool" data-done={choice.settled || undefined} aria-label="In the game">
    <p className="side-word">
      <b>{choice.settled ? 'In the game, settled' : 'In the game'}</b>
      <span>{MomentWords.poolOf(choice.pool.length, wish)}</span>
    </p>
    {choice.pool.length === 0 ? null : (
      <div className="pool-sounds">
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
    )}
  </section>
)

type Props = SlidesProps & {
  readonly isPlayingAll: boolean
  readonly isIn: boolean
  readonly hasPool: boolean
  readonly mayChoose: boolean
  readonly isShut: Readonly<Partial<Record<Command, boolean>>>
  readonly onCommand: (command: Command) => void
  /** The pool, or on a phone the wish: what the thumb reaches for besides the commands. */
  readonly children: ReactNode
}

export const SoundBar = (props: Props) => {
  const { hand, isPlayingAll, isIn, hasPool, mayChoose, isShut, onCommand, onBend } = props
  const shown = {
    ...COMMAND,
    ...(isPlayingAll
      ? { all: { ...COMMAND.all, label: 'Hold', icon: <Pause aria-hidden /> } }
      : {}),
    ...(isIn ? { pool: { ...COMMAND.pool, label: 'Take it out', icon: <X aria-hidden /> } } : {}),
    ...(hasPool ? {} : { settle: { ...COMMAND.settle, label: 'Skip' } }),
  }
  return (
    <section className="aud-bar" data-tab="sounds" aria-label="What can be done now">
      {props.children}
      <div className="aud-bend" data-away={hand === null || undefined}>
        <Slides hand={hand} onBend={onBend} />
      </div>
      <div className="aud-commands">
        {[...LISTENING, ...(mayChoose ? CHOOSING : [])].map((command) => {
          const { label, key, icon, ...rest } = shown[command]
          const isOff = isShut[command] === true
          // What cannot be done now keeps its room, so that nothing jumps as it comes.
          const isAway = OF_HAND.has(command)
            ? hand === null || (command === 'today' && isOff)
            : command === 'undo' && isOff
          return (
            <button
              key={command}
              type="button"
              className="aud-command"
              data-only={'onlyDesk' in rest ? 'desk' : undefined}
              data-primary={(command === 'pool' && hand !== null) || undefined}
              data-command={command}
              data-away={isAway || undefined}
              disabled={isOff || isAway}
              {...handsFree}
              onClick={() => onCommand(command)}
            >
              {icon}
              <span>{label}</span>
              <kbd aria-hidden>{key}</kbd>
            </button>
          )
        })}
      </div>
    </section>
  )
}
