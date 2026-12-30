import { StateWord } from '../../../design/controls'
import type { GameCard, Item, ShownLine } from '../../../shared/games/gamesApi'
import { atWork, isHeard } from './boardWords'
import type { GamesClient } from './gamesClient'
import { ItemRow } from './ItemRow'
import { OpenStop } from './OpenStop'

/** Which stop of which item stands open. */
export type OpenedStop = {
  readonly game: string
  readonly line: string
  readonly item: string
  readonly stop: string
}

type Shared = {
  readonly game: GameCard
  readonly opened: OpenedStop | null
  readonly now: Date
  readonly client: Pick<GamesClient, 'say' | 'takeBack' | 'fileUrl'>
  readonly onOpen: (stop: OpenedStop | null) => void
  readonly onChanged: () => Promise<void>
  /** Asks for the older ones of a line: here, or by going to the game's own page. */
  readonly onMore: (line: ShownLine) => void
}

type Props = Shared & { readonly line: ShownLine }

const Items = ({ game, line, opened, now, client, onOpen, onChanged }: Omit<Props, 'onMore'>) =>
  line.items.map((item: Item) => {
    const at = { game: game.id, line: line.id, item: item.id }
    const isHere = opened?.game === at.game && opened.line === at.line && opened.item === at.item
    const stop = isHere ? opened.stop : null
    return (
      <li key={item.id}>
        <ItemRow
          item={item}
          line={line}
          open={stop}
          isLive={isHeard(game, now)}
          now={now}
          urlOf={(file) => client.fileUrl(game.id, file)}
          onOpen={(to) => onOpen(to === null ? null : { ...at, stop: to })}
        />
        {stop === null ? null : (
          <OpenStop
            key={stop}
            {...at}
            line={line}
            item={item}
            stop={stop}
            maySteer={game.may !== 'looks'}
            now={now}
            client={client}
            onChanged={onChanged}
          />
        )}
      </li>
    )
  })

const LineOf = ({ line, onMore, ...shared }: Props) => (
  <div className="gm-line" style={{ ['--stops' as string]: line.stops.length }}>
    <div className="gm-stops type-label quiet" aria-hidden="true">
      <span>{line.name}</span>
      {line.stops.map(({ id, name }) => (
        <span key={id}>{name}</span>
      ))}
    </div>
    <ul>
      <Items line={line} {...shared} />
    </ul>
    {line.older ? (
      <button type="button" className="text-link gm-more" onClick={() => onMore(line)}>
        Show older ones
      </button>
    ) : null}
  </div>
)

/** A game with its lines, newest work first. */
export const GameLines = (shared: Shared) => {
  const { game, now } = shared
  const isBusy = isHeard(game, now) && game.agents > 0
  return (
    <section className="gm-game" aria-labelledby={`game-${game.id}`}>
      <div className="gm-head">
        <h2 id={`game-${game.id}`}>{game.name}</h2>
        {isBusy ? (
          <StateWord state="running">{atWork(game, now)}</StateWord>
        ) : (
          <span className="quiet type-label">{atWork(game, now)}</span>
        )}
      </div>
      {game.lines
        .filter((line) => line.items.length > 0)
        .map((line) => (
          <LineOf key={line.id} line={line} {...shared} />
        ))}
    </section>
  )
}
