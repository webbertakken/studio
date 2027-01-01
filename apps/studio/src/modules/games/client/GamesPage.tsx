import type { ReactNode } from 'react'
import { useState } from 'react'
import { useNow } from '../../../client/time'
import { Chip } from '../../../design/controls'
import { SearchMenu } from '../../../design/SearchMenu'
import { appTools, type AppView } from '../../../shared/apps'
import type { Board, GameCard } from '../../../shared/games/gamesApi'
import { atWork, lead } from './boardWords'
import { GameLines, type HeardPlace, type OpenedStop } from './GameLines'
import type { GamesClient } from './gamesClient'
import type { Tries } from './PlayPairs'

/** The games and how their agents make them (docs/specs/011-games/games.md): every game, or one. */

const hasWork = ({ lines }: GameCard): boolean => lines.some((line) => line.items.length > 0)

const newestOf = ({ lines }: GameCard): string =>
  lines.flatMap(({ items }) => items.map((one) => one.at)).reduce((a, b) => (a > b ? a : b), '')

/** Games that agents are at come first, then those with the newest work. */
export const inOrder = (games: readonly GameCard[], now: Date): readonly GameCard[] => {
  const busy = (game: GameCard) => Number(atWork(game, now).isBusy)
  return games.toSorted((a, b) => busy(b) - busy(a) || newestOf(b).localeCompare(newestOf(a)))
}

type Props = {
  readonly games: readonly GameCard[]
  /** The one game that stands open; null for all of them. */
  readonly shown: string | null
  readonly names: Board['names']
  /** The apps of the person, whose tools stand with their games. */
  readonly apps: ReadonlyArray<AppView>
  readonly opened: OpenedStop | null
  readonly client: Pick<GamesClient, 'say' | 'takeBack' | 'fileUrl' | 'next'>
  readonly access: ReactNode
  readonly onShow: (game: string | null) => void
  readonly onOpen: (stop: OpenedStop | null) => void
  readonly onHear: (heard: HeardPlace) => void
  readonly onOlder: () => void
  readonly onChanged: () => Promise<void>
  readonly now?: Date
}

/** So many games stand beside the menu as chips, for one press (default). */
const CHIPS_MOST = 6
const ALL = ''

/** The way to a game: a few as chips, and a menu that finds any. On a phone the menu alone, as chips would fill it. */
const Finder = ({ names, shown, onShow }: Pick<Props, 'names' | 'shown' | 'onShow'>) => {
  const made = names.filter((game) => game.makes)
  const current = names.find((game) => game.id === shown)
  const first = made.slice(0, CHIPS_MOST)
  const chips = current && !first.includes(current) ? [current, ...first] : first
  const choices =
    made.length > 0 && shown !== null ? [{ id: ALL, name: 'All games' }, ...made] : made
  return (
    <fieldset className="gm-finder" aria-label="Games">
      <Chip aria-pressed={shown === null} onClick={() => onShow(null)}>
        All games
      </Chip>
      {chips.map((game) => (
        <Chip key={game.id} aria-pressed={game.id === shown} onClick={() => onShow(game.id)}>
          {game.name}
        </Chip>
      ))}
      <SearchMenu
        label="Find a game"
        current={current?.name ?? 'All games'}
        choices={choices}
        others={{ title: 'Nothing to make yet', choices: names.filter((game) => !game.makes) }}
        none="No game by that name"
        onPick={(id) => onShow(id === ALL ? null : id)}
      />
    </fieldset>
  )
}

export const GamesPage = ({ now: givenNow, ...props }: Props) => {
  const now = useNow(givenNow)
  // What was typed and not said yet stays while other stops are looked at.
  const [drafts] = useState(() => new Map<string, string>())
  const [tries] = useState<Tries>(() => new Map())
  const {
    games,
    names,
    apps,
    shown,
    access,
    opened,
    client,
    onShow,
    onOpen,
    onHear,
    onOlder,
    onChanged,
  } = props
  const toolsOf = ({ slug }: Pick<GameCard, 'slug'>) => appTools(apps, slug)
  // One game stands there with its tools before it told of any work.
  const working = inOrder(
    games.filter((game) => hasWork(game) || (shown !== null && toolsOf(game).length > 0)),
    now,
  )
  if (names.length === 0)
    return (
      <div className="games">
        <p className="type-headline">No game is open to you yet.</p>
        {access}
      </div>
    )
  return (
    <div className="games">
      <div className="gm-top">
        <p className="gm-lead">{lead(games, now)}</p>
        {access}
      </div>
      {names.length > 1 ? (
        <Finder
          names={names.map((game) => ({ ...game, makes: game.makes || toolsOf(game).length > 0 }))}
          shown={shown}
          onShow={onShow}
        />
      ) : null}
      {working.map((game) => (
        <GameLines
          key={game.id}
          game={game}
          tools={toolsOf(game)}
          opened={opened}
          now={now}
          client={client}
          drafts={drafts}
          tries={tries}
          onOpen={onOpen}
          onHear={onHear}
          onChanged={onChanged}
          onMore={() => (shown === null ? onShow(game.id) : onOlder())}
        />
      ))}
      {working.length === 0 ? (
        <p className="gm-none">
          {shown === null
            ? 'No game has told of its work yet.'
            : 'This game has told of no work yet.'}
        </p>
      ) : null}
    </div>
  )
}
