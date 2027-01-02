import { useState } from 'react'
import { useSettle } from '../../../client/useSettle'
import { StateWord } from '../../../design/controls'
import type { AppTool } from '../../../shared/apps'
import type { Answered, GameCard, Item, ShownLine } from '../../../shared/games/gamesApi'
import { ToolLinks } from '../../apps/client/ToolLinks'
import { auditionClient } from '../../audition/client/auditionClient'
import { answerOf, askedAt } from './answering'
import { AnswerQuestions } from './AnswerQuestions'
import { atWork, isHeard } from './boardWords'
import { Funnel, type Opens } from './Funnel'
import type { GamesClient } from './gamesClient'
import { ItemRow } from './ItemRow'
import { type Drafts, OpenStop } from './OpenStop'
import { atPlay, PlayPairs, type Tries } from './PlayPairs'

/** Which stop of which item stands open. */
export type OpenedStop = {
  readonly game: string
  readonly line: string
  readonly item: string
  readonly stop: string
}

/** A moment of a game in Audition; none for all of them. */
export type HeardPlace = {
  readonly game: string
  readonly tab: 'sounds' | 'music'
  readonly moment?: string
}

const placeOf = (line: ShownLine, moment?: string): HeardPlace | null =>
  line.audition === null
    ? null
    : {
        game: line.audition,
        tab: line.id === 'music' ? 'music' : 'sounds',
        ...(moment !== undefined && { moment }),
      }

export const addressOf = ({ game, tab, moment }: HeardPlace): string =>
  `/audition/${game}?${new URLSearchParams({ tab, ...(moment !== undefined && { moment }) }).toString()}`

type Shared = {
  readonly game: GameCard
  /** What apps offer to make things for it. */
  readonly tools: ReadonlyArray<AppTool>
  readonly opened: OpenedStop | null
  readonly now: Date
  readonly client: Pick<GamesClient, 'say' | 'takeBack' | 'fileUrl' | 'next'>
  readonly onOpen: (stop: OpenedStop | null) => void
  readonly onChanged: () => Promise<void>
  readonly drafts: Drafts
  /** How far each one that was played is. */
  readonly tries: Tries
  /** Goes to where a sound or a song is heard and chosen. */
  readonly onHear: (heard: HeardPlace) => void
  /** Shows the older ones: here, or by going to the game's own page. */
  readonly onMore: () => void
}

type Props = Shared & { readonly line: ShownLine }

/** From an item that was answered a person goes on among those that were answered so. */
const amongOf = (item: Item): Answered => {
  const answer = answerOf(item)
  return answer === null ? 'not' : answer ? 'yes' : 'no'
}

const Items = ({
  game,
  line,
  opened,
  now,
  client,
  onOpen,
  onChanged,
  onHear,
  drafts,
  tries,
}: Omit<Props, 'onMore'>) =>
  line.items.map((item: Item) => {
    const at = { game: game.id, line: line.id, item: item.id }
    const isHere = opened?.game === at.game && opened.line === at.line && opened.item === at.item
    const stop = isHere ? opened.stop : null
    const heard = placeOf(line, item.id)
    const atHand = atPlay(item)
    const shared = { line, client, onChanged }
    const maySteer = game.may !== 'looks'
    return (
      <li key={item.id}>
        <ItemRow
          item={item}
          line={line}
          open={stop}
          isLive={line.audition !== null || isHeard(game, now)}
          now={now}
          urlOf={(file) =>
            heard ? auditionClient.fileUrl(heard.game, file) : client.fileUrl(game.id, file)
          }
          leadsTo={heard ? addressOf(heard) : undefined}
          onOpen={(to) => {
            if (heard) onHear(heard)
            else onOpen(to === null ? null : { ...at, stop: to })
          }}
        />
        {stop === null ? null : atHand?.stop === stop ? (
          <PlayPairs
            {...shared}
            maySteer={maySteer}
            now={now}
            game={game.id}
            first={atHand}
            tries={tries}
            onClose={() => onOpen(null)}
          />
        ) : askedAt(item)?.result.stop === stop ? (
          <AnswerQuestions
            {...shared}
            game={game.id}
            first={item}
            among={amongOf(item)}
            mayAnswer={game.may === 'owns'}
            onClose={() => onOpen(null)}
          />
        ) : (
          <OpenStop
            key={stop}
            {...shared}
            maySteer={maySteer}
            now={now}
            game={game.id}
            item={item}
            stop={stop}
            drafts={drafts}
          />
        )}
      </li>
    )
  })

/** A wide stop is as wide as two photos of four by three at the height of the others. */
const columnsOf = ({ stops }: ShownLine): string =>
  stops.map(({ wide }) => `minmax(0, ${wide ? '1.6667fr' : '1fr'})`).join(' ')

/** The counts of a line, and what is played or answered from there: it may lie far behind the rows on the page. */
const Counts = ({ game, line, now, client, tries, onChanged }: Omit<Props, 'onMore'>) => {
  const [first, setFirst] = useState<ReturnType<typeof atPlay>>(null)
  const [asked, setAsked] = useState<{ readonly item: Item; readonly among: Answered }>()
  const open = (opens: Opens) =>
    void settle(
      () => client.next({ game: game.id, line: line.id }, opens === 'plays' ? undefined : opens),
      ({ item }) => {
        if (opens === 'plays') setFirst(item && atPlay(item))
        else if (item) setAsked({ item, among: opens })
      },
    )
  const { refusal, busy, settle } = useSettle(async () => {})
  return (
    <>
      <Funnel line={line} isBusy={busy} onOpen={open} />
      {refusal === undefined ? null : (
        <p className="row-refusal" role="alert">
          {refusal}
        </p>
      )}
      {first ? (
        <PlayPairs
          game={game.id}
          line={line}
          first={first}
          maySteer={game.may !== 'looks'}
          now={now}
          client={client}
          tries={tries}
          onChanged={onChanged}
          onClose={() => setFirst(null)}
        />
      ) : null}
      {asked ? (
        <AnswerQuestions
          game={game.id}
          line={line}
          first={asked.item}
          among={asked.among}
          mayAnswer={game.may === 'owns'}
          client={client}
          onChanged={onChanged}
          onClose={() => setAsked(undefined)}
        />
      ) : null}
    </>
  )
}

const LineOf = ({ line, onMore, ...shared }: Props) => (
  <div className="gm-line" style={{ ['--stops' as string]: columnsOf(line) }}>
    <Counts line={line} {...shared} />
    <div className="gm-stops type-label quiet" aria-hidden="true">
      <span>{line.name}</span>
      {line.stops.map(({ id, name }) => (
        <span key={id}>{name}</span>
      ))}
    </div>
    <ul aria-label={line.name}>
      <Items line={line} {...shared} />
    </ul>
    {line.more ? (
      <button
        type="button"
        className="text-link gm-more"
        onClick={() => {
          const heard = placeOf(line)
          if (heard) shared.onHear(heard)
          else onMore()
        }}
      >
        Show older ones
      </button>
    ) : null}
  </div>
)

/** A game with its lines, newest work first. */
export const GameLines = (shared: Shared) => {
  const { game, tools, now } = shared
  const { isBusy, says } = atWork(game, now)
  return (
    <section className="gm-game" aria-labelledby={`game-${game.id}`}>
      <div className="gm-head">
        <h2 id={`game-${game.id}`}>{game.name}</h2>
        {isBusy ? (
          <StateWord state="running">{says}</StateWord>
        ) : (
          <span className="quiet type-label">{says}</span>
        )}
        <ToolLinks of={game.name} tools={tools} />
      </div>
      {game.lines
        .filter((line) => line.items.length > 0)
        .map((line) => (
          <LineOf key={line.id} line={line} {...shared} />
        ))}
    </section>
  )
}
