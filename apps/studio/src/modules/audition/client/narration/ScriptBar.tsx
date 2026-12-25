import { Check, Pause, Play, Undo2 } from 'lucide-react'
import type { ReactNode } from 'react'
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
    </section>
  )
}
