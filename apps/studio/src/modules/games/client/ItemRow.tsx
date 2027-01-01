import type { Item, Line } from '../../../shared/games/gamesApi'
import { answerOf } from './answering'
import { type Under, underStop } from './boardWords'
import { StopPicture } from './StopPicture'

/** One item as the row of its stops (games.md): what each left behind, where an agent works now, and whose word stands. */

const Caption = ({ under, stop }: { readonly under: Under; readonly stop: string }) => (
  <span className="gm-caption" data-kind={under?.kind}>
    <span className="visually-hidden">{stop}</span>
    <span className="gm-stop-name" aria-hidden="true">
      {stop}
    </span>
    {under && 'isYours' in under && under.isYours ? <span className="gm-yours">You</span> : null}
    {under ? <span className="gm-under">{under.text}</span> : null}
  </span>
)

type Props = {
  readonly item: Item
  readonly line: Line
  /** The stop that stands open under the row, if one does. */
  readonly open: string | null
  readonly isLive: boolean
  readonly now: Date
  readonly urlOf: (file: string) => string
  readonly onOpen: (stop: string | null) => void
  /** Where its stops are heard and chosen, when that is a page of its own: a press goes there. */
  readonly leadsTo?: string | undefined
}

export const ItemRow = ({ item, line, open, isLive, now, urlOf, onOpen, leadsTo }: Props) => {
  const results = new Map(item.results.map((one) => [one.stop, one]))
  const furthest = line.stops.findLastIndex(({ id }) => results.has(id))
  const isShown = ({ id }: Line['stops'][number]) => results.get(id)?.pictures !== undefined
  const leads = (line.stops.find((one) => one.wide && isShown(one)) ?? line.stops.findLast(isShown))
    ?.id
  return (
    <div className="gm-row">
      <div className="gm-name">
        <h3>{item.name}</h3>
        {item.by === undefined ? null : <p className="quiet type-label">{item.by}</p>}
      </div>
      {line.stops.map(({ id, name, wide }, index) => {
        const result = results.get(id)
        if (result === undefined)
          return (
            <div key={id} className="gm-stop" data-empty data-wide={wide}>
              <span className="gm-frame" />
              <span className="visually-hidden">
                {name}: {index < furthest ? 'nothing was kept' : 'not yet'}
              </span>
            </div>
          )
        const under = underStop(item, id, { result, isLive, now })
        const shown = (
          <>
            <span className="gm-frame">
              {result.pictures ? (
                <StopPicture pictures={result.pictures} chosen={result.chosen} urlOf={urlOf} />
              ) : (
                <span className="gm-words">{result.words ?? (result.now ? '' : name)}</span>
              )}
              {result.play ? <span className="gm-play-sign">Play</span> : null}
              {result.asks && answerOf(item) === null ? (
                <span className="gm-play-sign">Answer</span>
              ) : null}
            </span>
            <Caption under={under} stop={name} />
          </>
        )
        const looks = {
          className: 'gm-stop',
          'data-kind': under?.kind,
          'data-wide': wide,
          'data-leads': id === leads || undefined,
        }
        return leadsTo === undefined ? (
          <button
            key={id}
            type="button"
            {...looks}
            {...(result.play || result.asks
              ? { 'aria-haspopup': 'dialog' as const }
              : { 'aria-expanded': open === id })}
            onClick={() => onOpen(open === id ? null : id)}
          >
            {shown}
          </button>
        ) : (
          <a
            key={id}
            href={leadsTo}
            {...looks}
            onClick={(event) => {
              if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return
              event.preventDefault()
              onOpen(id)
            }}
          >
            {shown}
          </a>
        )
      })}
    </div>
  )
}
