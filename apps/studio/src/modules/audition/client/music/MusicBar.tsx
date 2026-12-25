import { Check, Pause, Play, Plus, SkipBack, SkipForward, Undo2, X } from 'lucide-react'
import type { ReactNode } from 'react'
import type { Song } from '../../../../shared/audition/auditionApi'
import { handsFree } from '../handsFree'
import type { Command } from '../keys'
import { MusicWords } from './musicWords'

/** The bar at the foot of the songs: the one in hand, and what can be done now, each with its key. */

type Props = {
  readonly song: Song | null
  readonly isPlaying: boolean
  readonly isIn: boolean
  readonly mayChoose: boolean
  /** Whether the place holds a song. */
  readonly hasSongs: boolean
  readonly canUndo: boolean
  readonly onCommand: (command: Command) => void
}

type Entry = {
  readonly command: Command
  readonly label: string
  readonly key: string
  readonly icon: ReactNode
  readonly isShut?: boolean
  readonly onlyDesk?: boolean
  readonly isPrimary?: boolean
}

const entriesOf = ({
  song,
  isPlaying,
  isIn,
  mayChoose,
  hasSongs,
  canUndo,
}: Props): readonly Entry[] => [
  {
    command: 'back',
    label: 'Back',
    key: 'Z',
    icon: <SkipBack aria-hidden />,
    onlyDesk: true,
    isShut: !hasSongs,
  },
  {
    command: 'all',
    label: isPlaying ? 'Hold' : 'Play',
    key: 'Space',
    icon: isPlaying ? <Pause aria-hidden /> : <Play aria-hidden />,
    isShut: !hasSongs,
  },
  {
    command: 'on',
    label: 'On',
    key: 'X',
    icon: <SkipForward aria-hidden />,
    onlyDesk: true,
    isShut: !hasSongs,
  },
  ...(mayChoose
    ? ([
        {
          command: 'pool',
          label: isIn ? 'Take it out' : 'Put it in',
          key: 'V',
          icon: isIn ? <X aria-hidden /> : <Plus aria-hidden />,
          isShut: song === null,
          isPrimary: song !== null,
        },
        {
          command: 'settle',
          label: 'Next place',
          key: 'Enter',
          icon: <Check aria-hidden />,
          isShut: !hasSongs,
        },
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

export const MusicBar = (props: Props) => {
  const { song, hasSongs, onCommand } = props
  const nothing = hasSongs ? 'Space plays the first song. A key or a press plays any.' : ''
  return (
    <section className="aud-bar music-bar" aria-label="The song in hand">
      <div className="aud-hand">
        <strong>{song?.title ?? 'Nothing in hand'}</strong>
        <p>{song === null ? nothing : MusicWords.aboutOf(song)}</p>
      </div>
      <div className="aud-commands">
        {entriesOf(props).map(
          ({ command, label, key, icon, isShut = false, onlyDesk = false, isPrimary = false }) => (
            <button
              key={command}
              type="button"
              className="aud-command"
              data-only={onlyDesk ? 'desk' : undefined}
              data-primary={isPrimary || undefined}
              disabled={isShut}
              {...handsFree}
              onClick={() => onCommand(command)}
            >
              {icon}
              <span>{label}</span>
              <kbd aria-hidden>{key}</kbd>
            </button>
          ),
        )}
      </div>
      <p className="music-level">10 dB under the narrator, and lower still while he speaks.</p>
    </section>
  )
}
