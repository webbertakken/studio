import { Grid3x3, History, Pause, Play, SkipBack, SkipForward } from 'lucide-react'
import { type ReactNode, useSyncExternalStore } from 'react'
import type { ChosenSound } from '../../../../shared/audition/auditionApi'
import { handsFree } from '../handsFree'
import type { Command } from '../keys'
import type { RoundPlayer } from './roundPlayer'

/** The bar at the foot of a round: what it plays, and what can be done with it, each with its key. */

type Props = {
  readonly player: RoundPlayer
  readonly choiceAt: (moment: string) => ChosenSound
  readonly onCommand: (command: Command) => void
}

type Entry = {
  readonly command: Command
  readonly label: string
  readonly key: string
  readonly icon: ReactNode
  readonly isOn?: boolean
  readonly isShut?: boolean
}

export const RoundBar = ({ player, choiceAt, onCommand }: Props) => {
  const { isPlaying, isReady, isToday } = useSyncExternalStore(player.listen, player.get)
  const isAllToday =
    player.linesAnew() === 0 &&
    player.round.sounds.every(({ moment }) => choiceAt(moment.id).pool.length === 0)
  const commands: readonly Entry[] = [
    { command: 'back', label: 'One back', key: 'Z', icon: <SkipBack aria-hidden /> },
    isPlaying
      ? { command: 'all', label: 'Hold', key: 'Space', icon: <Pause aria-hidden /> }
      : { command: 'all', label: 'Play it', key: 'Space', icon: <Play aria-hidden /> },
    { command: 'on', label: 'One on', key: 'X', icon: <SkipForward aria-hidden /> },
    {
      command: 'today',
      label: 'Today’s',
      key: 'C',
      icon: <History aria-hidden />,
      isOn: isToday,
      isShut: isAllToday,
    },
    { command: 'round', label: 'The moments', key: 'B', icon: <Grid3x3 aria-hidden /> },
  ]
  return (
    <section className="aud-bar round-bar" aria-label="What is played">
      <div className="aud-hand">
        <strong>{player.round.name}</strong>
        <output>
          {isPlaying && !isReady
            ? 'Its sounds are on their way.'
            : isToday
              ? 'It plays as the game sounds today. C brings the choice back.'
              : 'It plays what is chosen so far. A moment without a choice has today’s sound.'}
        </output>
      </div>
      <div className="aud-commands">
        {commands.map(({ command, label, key, icon, isOn, isShut = false }) => (
          <button
            key={command}
            type="button"
            className="aud-command"
            aria-pressed={isOn}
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
