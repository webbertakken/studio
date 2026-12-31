import {
  ArrowRight,
  AudioLines,
  Ban,
  Check,
  FastForward,
  Pause,
  Play,
  Plus,
  SkipBack,
  SkipForward,
  Undo2,
  X,
} from 'lucide-react'
import type { ReactNode } from 'react'
import { handsFree } from '../handsFree'
import type { Command } from '../keys'
import { MomentWords } from '../momentWords'
import type { MusicDesk } from './musicDesk'

/** The bar at the foot: the songs the game plays, and what can be done with the song in hand, each with its key. */

/** What a key of the bar does: a command of every tab, or a short way to hear a song. */
export type SongCommand = Command | 'loudest' | 'short' | 'not'

type Entry = {
  readonly command: SongCommand
  readonly label: ReactNode
  readonly key: string
  readonly icon: ReactNode
  readonly onlyDesk?: boolean
}

const LISTENING: readonly Entry[] = [
  { command: 'back', label: 'Back', key: 'Z', icon: <SkipBack aria-hidden />, onlyDesk: true },
  { command: 'on', label: 'On', key: 'X', icon: <SkipForward aria-hidden />, onlyDesk: true },
  {
    command: 'short',
    label: 'In 30 s',
    key: 'K',
    icon: <FastForward aria-hidden />,
    onlyDesk: true,
  },
  { command: 'loudest', label: 'Loudest', key: 'L', icon: <AudioLines aria-hidden /> },
  { command: 'all', label: 'Play', key: 'Space', icon: <Play aria-hidden /> },
]
const CHOOSING: readonly Entry[] = [
  { command: 'not', label: 'Not this', key: 'G', icon: <Ban aria-hidden />, onlyDesk: true },
  { command: 'pool', label: 'Keep', key: 'V', icon: <Plus aria-hidden /> },
  {
    command: 'settle',
    label: (
      <>
        Next<i> place</i>
      </>
    ),
    key: 'Enter',
    icon: <ArrowRight aria-hidden />,
  },
  { command: 'undo', label: 'Undo', key: '⌫', icon: <Undo2 aria-hidden /> },
]

type PoolProps = {
  readonly desk: MusicDesk
  /** How many songs the game would like here. */
  readonly wish: number
  readonly mayChoose: boolean
  readonly onKeep: (file: string) => void
}

/** The songs the game plays at the place, in their order, each to hear and with a way out. */
export const SongPool = ({ desk, wish, mayChoose, onKeep }: PoolProps) => {
  const { pool, settled } = desk.choiceAt(desk.get().place)
  return (
    <section className="pool" data-done={settled || undefined} aria-label="In the game">
      <p className="side-word">
        <b>{settled ? 'In the game, settled' : 'In the game'}</b>
        <span>{MomentWords.poolOf(pool.length, wish)}</span>
      </p>
      {pool.length === 0 ? null : (
        <ol className="pool-sounds">
          {pool.map((file) => {
            const title = desk.songOf(file)?.title ?? 'A song'
            return (
              <li key={file} className="pool-sound">
                <button type="button" {...handsFree} onClick={() => desk.press(file)}>
                  <Check aria-hidden />
                  <span>{title}</span>
                </button>
                {mayChoose ? (
                  <button
                    type="button"
                    className="pool-out"
                    aria-label={`Take ${title} out`}
                    {...handsFree}
                    onClick={() => onKeep(file)}
                  >
                    <X aria-hidden />
                  </button>
                ) : null}
              </li>
            )
          })}
        </ol>
      )}
    </section>
  )
}

type Props = {
  readonly hasHand: boolean
  readonly playing: ReturnType<MusicDesk['get']>['playing']
  readonly isIn: boolean
  /** Whether the song in hand was turned down. */
  readonly isRefused: boolean
  readonly mayChoose: boolean
  /** Whether a row of the place can be heard. */
  readonly hasSongs: boolean
  readonly canUndo: boolean
  readonly onCommand: (command: SongCommand) => void
  /** The songs that are in, or on a phone the wish. */
  readonly children: ReactNode
}

export const MusicBar = (props: Props) => {
  const { hasHand, playing, isIn, isRefused, mayChoose, hasSongs, canUndo } = props
  const { onCommand, children } = props
  const shut: Partial<Record<SongCommand, boolean>> = {
    not: !hasHand,
    pool: !hasHand,
    undo: !canUndo,
  }
  const pressed = (command: SongCommand): boolean | undefined => {
    if (command === 'not') return isRefused
    return command === 'loudest' || command === 'short' ? playing?.way === command : undefined
  }
  const shown = (entry: Entry): Entry => {
    if (entry.command === 'all' && playing !== null)
      return { ...entry, label: 'Hold', icon: <Pause aria-hidden /> }
    if (entry.command === 'pool' && isIn)
      return { ...entry, label: 'Take it out', icon: <X aria-hidden /> }
    return entry
  }
  return (
    <section className="aud-bar" data-tab="music" aria-label="What can be done now">
      {children}
      <div className="aud-commands">
        {[...LISTENING, ...(mayChoose ? CHOOSING : [])].map((entry) => {
          const { command, label, key, icon, onlyDesk = false } = shown(entry)
          const isListening = LISTENING.includes(entry)
          // Undoing keeps its room while there is nothing to undo, so that nothing jumps as it comes.
          const isAway = command === 'undo' && !canUndo
          return (
            <button
              key={command}
              type="button"
              className="aud-command"
              data-only={onlyDesk ? 'desk' : undefined}
              data-primary={(command === 'pool' && hasHand) || undefined}
              data-command={command}
              data-away={isAway || undefined}
              aria-pressed={pressed(command)}
              disabled={isListening ? !hasSongs : (shut[command] ?? false)}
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
