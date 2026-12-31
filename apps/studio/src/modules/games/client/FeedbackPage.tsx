import { Link } from '@tanstack/react-router'
import { useNow } from '../../../client/time'
import { useSettle } from '../../../client/useSettle'
import { Pill } from '../../../design/controls'
import type { Feedback } from '../../../shared/games/gamesApi'
import { became, wordsOf } from './boardWords'
import type { GamesClient } from './gamesClient'

/** What people said and no agent has answered yet (docs/specs/011-games/games.md, Pending feedback), house by house. */

type House = Feedback['houses'][number]
type Pending = House['words'][number]

type RowProps = {
  readonly word: Pending
  readonly now: Date
  readonly client: Pick<GamesClient, 'takeBack'>
  readonly onChanged: () => Promise<void>
}

const Row = ({ word, now, client, onChanged }: RowProps) => {
  const { refusal, busy, settle } = useSettle(onChanged)
  const { game, line, item, itemName, stop } = word
  return (
    <li>
      <div>
        <h3>
          {itemName === null || stop === null ? (
            (itemName ?? 'An item that is no more')
          ) : (
            <Link
              to="/games/$game"
              params={{ game: game.id }}
              search={{ game: game.id, line, item, stop }}
            >
              {itemName}
            </Link>
          )}
        </h3>
        <p className="quiet type-label">{game.name}</p>
      </div>
      <div>
        <p>
          <span className="gm-yours">{word.mine ? 'You' : word.by}</span> {wordsOf(word)}
        </p>
        <p className="quiet type-label">
          {word.reach === 'line' ? 'For all from now on. ' : ''}
          {became(word, now)}
        </p>
        {word.mine ? (
          <Pill
            variant="quiet"
            disabled={busy}
            onClick={() => void settle(() => client.takeBack(game.id, word.id))}
          >
            Take it back
          </Pill>
        ) : null}
        {refusal === undefined ? null : (
          <p className="row-refusal" role="alert">
            {refusal}
          </p>
        )}
      </div>
    </li>
  )
}

export const FeedbackPage = ({
  houses,
  now: givenNow,
  ...asked
}: Omit<RowProps, 'word' | 'now'> & {
  readonly houses: readonly House[]
  readonly now?: Date
}) => {
  const now = useNow(givenNow)
  return (
    <div className="games gm-feedback">
      <div className="gm-top">
        <p className="gm-lead">
          {houses.length === 0
            ? 'Agents have answered all that was said.'
            : 'What agents have still to answer, the oldest first.'}
        </p>
        <Link to="/games" className="text-link">
          All games
        </Link>
      </div>
      {houses.map(({ id, name, words }) => (
        <section key={id} className="gm-game" aria-labelledby={`house-${id}`}>
          <div className="gm-head">
            <h2 id={`house-${id}`}>{name}</h2>
            <span className="quiet type-label">{words.length} pending</span>
          </div>
          <ul>
            {words.map((word) => (
              <Row key={word.id} word={word} now={now} {...asked} />
            ))}
          </ul>
        </section>
      ))}
    </div>
  )
}
