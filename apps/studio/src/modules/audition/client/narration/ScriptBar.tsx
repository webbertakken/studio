import { Check, Pause, Play, Undo2 } from 'lucide-react'
import type { ReactNode } from 'react'
import type { StudioVoice } from '../../../../shared/audition/auditionApi'
import type { CueSheet } from '../../../../shared/audition/cueSheet'
import { handsFree } from '../handsFree'
import type { Command } from '../keys'
import { LineWords } from './lineWords'

/** The bar at the foot of the lines: who says them, and what can be done now, each with its key. */

type Props = {
  readonly voice: CueSheet['voices'][number] | undefined
  /** The languages of the game. */
  readonly languages: readonly string[]
  readonly isSayingAll: boolean
  readonly mayChoose: boolean
  readonly canUndo: boolean
  readonly onCommand: (command: Command) => void
  /** What the studio's voice may still say; null while it is not known, and for who may only listen. */
  readonly studio: StudioVoice | null
  /** The lines of the whole game that wait for a voice, and the characters they take. */
  readonly waiting: { readonly lines: number; readonly characters: number }
  /** Why they cannot be said now; null when they can. */
  readonly whyNot: string | null
  readonly isBeingSaid: boolean
  readonly onSayWaiting: () => void
}

/** What the voice may still say, and the lines that wait for it. */
const Voice = ({ studio, waiting, whyNot, isBeingSaid, onSayWaiting }: Props) => {
  if (studio === null) return null
  const { standing, left, most } = studio
  if (standing !== 'ready') return <p className="script-voice">{LineWords.SILENT[standing]}</p>
  const { lines, characters } = waiting
  const isNone = lines === 0
  const isShut = isNone || whyNot !== null || isBeingSaid
  return (
    <div className="script-voice" data-done={isNone || undefined}>
      <div>
        <p>
          <strong>{LineWords.characters(left).split(' ')[0]}</strong> characters left
        </p>
        <span className="line-meter" aria-hidden>
          <i style={{ width: `${(left / most) * 100}%` }} />
        </span>
      </div>
      <button
        type="button"
        className="line-say"
        aria-disabled={isShut}
        {...handsFree}
        onClick={() => {
          if (!isShut) onSayWaiting()
        }}
      >
        <span>
          {isNone
            ? 'Every line is said'
            : `Say ${lines === 1 ? 'the new line' : `${lines} new lines`}`}
        </span>
        {isNone ? null : <small> {whyNot ?? LineWords.characters(characters)}</small>}
      </button>
    </div>
  )
}

type Entry = {
  readonly command: Command
  readonly label: string
  readonly key: string
  readonly icon: ReactNode
  readonly isShut?: boolean
}

export const ScriptBar = (props: Props) => {
  const { voice, languages, isSayingAll, mayChoose, canUndo, onCommand } = props
  const commands: readonly Entry[] = [
    isSayingAll
      ? { command: 'all', label: 'Hold', key: 'Space', icon: <Pause aria-hidden /> }
      : { command: 'all', label: 'Say them all', key: 'Space', icon: <Play aria-hidden /> },
    ...(mayChoose
      ? ([
          { command: 'settle', label: 'Next moment', key: 'Enter', icon: <Check aria-hidden /> },
          {
            command: 'undo',
            label: 'Undo',
            key: '⌫',
            icon: <Undo2 aria-hidden />,
            isShut: !canUndo,
          },
        ] as const)
      : []),
  ]
  return (
    <section className="aud-bar script-bar" aria-label="The narrator">
      <div className="aud-hand">
        <strong>{voice?.name ?? 'The narrator'}</strong>
        <p>{LineWords.voiceOf(voice, languages)}</p>
      </div>
      <div className="aud-commands">
        {commands.map(({ command, label, key, icon, isShut = false }) => (
          <button
            key={command}
            type="button"
            className="aud-command"
            disabled={isShut}
            {...handsFree}
            onClick={() => onCommand(command)}
          >
            {icon}
            <span>{label}</span>
            <kbd aria-hidden>{key}</kbd>
          </button>
        ))}
      </div>
      <Voice {...props} />
    </section>
  )
}
