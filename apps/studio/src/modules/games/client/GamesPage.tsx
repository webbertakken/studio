import type { ReactNode } from 'react'
import { useId, useState } from 'react'
import { useNow } from '../../../client/time'
import { Chip } from '../../../design/controls'
import type { GameCard } from '../../../shared/games/gamesApi'
import { atWork, lead } from './boardWords'
import { GameLines, type HeardPlace, type OpenedStop } from './GameLines'
import type { GamesClient } from './gamesClient'
import type { Tries } from './PlayPairs'

/** The games and how their agents make them (docs/specs/011-games/games.md): every game, or one. */

/** Past so many games they are found by name as well (default). */
const FOUND_BY_NAME_FROM = 9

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
  readonly names: readonly Pick<GameCard, 'id' | 'name'>[]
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

/** On a phone the games are one list to pick from, as chips would fill the screen before any work shows. */
const Picker = ({ names, shown, onShow }: Pick<Props, 'names' | 'shown' | 'onShow'>) => (
  <select
    className="field gm-picker"
    aria-label="Which games"
    value={shown ?? ''}
    onChange={({ target }) => onShow(target.value === '' ? null : target.value)}
  >
    <option value="">All games</option>
    {names.map(({ id, name }) => (
      <option key={id} value={id}>
        {name}
      </option>
    ))}
  </select>
)

const Finder = ({ names, shown, onShow }: Pick<Props, 'names' | 'shown' | 'onShow'>) => {
  const [asked, setAsked] = useState('')
  const id = useId()
  const isMany = names.length >= FOUND_BY_NAME_FROM
  const wanted = asked.trim().toLowerCase()
  const listed =
    wanted === ''
      ? names.slice(0, FOUND_BY_NAME_FROM - 1)
      : names.filter(({ name }) => name.toLowerCase().includes(wanted))
  const current = names.find((one) => one.id === shown)
  const chips =
    current && !listed.includes(current) && wanted === '' ? [current, ...listed] : listed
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
      {isMany ? (
        <>
          <label className="visually-hidden" htmlFor={id}>
            Find a game
          </label>
          <input
            id={id}
            type="search"
            className="field gm-find"
            placeholder="Find a game"
            value={asked}
            onChange={(event) => setAsked(event.target.value)}
          />
        </>
      ) : null}
      {listed.length === 0 ? <span className="quiet">No game by that name</span> : null}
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
  const working = inOrder(games.filter(hasWork), now)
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
        <>
          <Finder names={names} shown={shown} onShow={onShow} />
          <Picker names={names} shown={shown} onShow={onShow} />
        </>
      ) : null}
      {working.map((game) => (
        <GameLines
          key={game.id}
          game={game}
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
