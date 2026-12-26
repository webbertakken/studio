import { Check, History, Pause, Play, Plus, SkipBack, SkipForward, Undo2, X } from 'lucide-react'
import type { ReactNode } from 'react'
import { STRETCH } from '../../../shared/audition/soundChoice'
import { handsFree } from './handsFree'
import type { Command } from './keys'
import { MomentWords } from './momentWords'
import type { Bend, DeskState } from './soundsDesk'

/** The bar at the foot: the words of the sound in hand, what can be done now with its key, and how it is bent. */

const COMMAND = {
  back: { label: 'Back', key: 'Z', icon: <SkipBack aria-hidden />, onlyDesk: true },
  all: { label: 'Play all', key: 'Space', icon: <Play aria-hidden /> },
  on: { label: 'On', key: 'X', icon: <SkipForward aria-hidden />, onlyDesk: true },
  today: { label: 'Today’s', key: 'C', icon: <History aria-hidden /> },
  pool: { label: 'Put it in', key: 'V', icon: <Plus aria-hidden /> },
  settle: { label: 'Next moment', key: 'Enter', icon: <Check aria-hidden /> },
  undo: { label: 'Undo', key: '⌫', icon: <Undo2 aria-hidden /> },
} as const satisfies Record<
  Exclude<Command, 'round'>,
  { label: string; key: string; icon: ReactNode; onlyDesk?: boolean }
>
const LISTENING: readonly (keyof typeof COMMAND)[] = ['back', 'all', 'on', 'today']
const CHOOSING: readonly (keyof typeof COMMAND)[] = ['pool', 'settle', 'undo']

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

type Props = {
  readonly state: Pick<DeskState, 'hand' | 'isPlayingAll'>
  readonly isIn: boolean
  readonly mayChoose: boolean
  readonly isShut: Readonly<Partial<Record<Command, boolean>>>
  readonly onCommand: (command: Command) => void
  readonly onBend: (change: Partial<Bend>) => void
}

export const SoundBar = ({ state, isIn, mayChoose, isShut, onCommand, onBend }: Props) => {
  const { hand, isPlayingAll } = state
  const shown = {
    ...COMMAND,
    ...(isPlayingAll
      ? { all: { ...COMMAND.all, label: 'Hold', icon: <Pause aria-hidden /> } }
      : {}),
    ...(isIn ? { pool: { ...COMMAND.pool, label: 'Take it out', icon: <X aria-hidden /> } } : {}),
  }
  const [semitones, stretch, decibels] = [
    hand?.semitones ?? 0,
    hand?.stretch ?? 1,
    decibelsOf(hand?.gain ?? 1),
  ]
  return (
    <section className="aud-bar" aria-label="The sound in hand">
      <div className="aud-hand">
        <strong>{hand?.name ?? 'Nothing in hand'}</strong>
        <p>{hand?.words ?? 'Space plays the thirty in turn. A key or a press plays one.'}</p>
      </div>
      <div className="aud-commands">
        {[...LISTENING, ...(mayChoose ? CHOOSING : [])].map((command) => {
          const { label, key, icon, ...rest } = shown[command]
          return (
            <button
              key={command}
              type="button"
              className="aud-command"
              data-only={'onlyDesk' in rest ? 'desk' : undefined}
              data-primary={(command === 'pool' && hand !== null) || undefined}
              disabled={isShut[command] === true}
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
    </section>
  )
}
