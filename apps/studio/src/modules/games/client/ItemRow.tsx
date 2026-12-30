import type { Item, Line } from '../../../shared/games/gamesApi'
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
}

export const ItemRow = ({ item, line, open, isLive, now, urlOf, onOpen }: Props) => {
  const results = new Map(item.results.map((one) => [one.stop, one]))
  const furthest = line.stops.findLastIndex(({ id }) => results.has(id))
  const reached = line.stops.findLast(({ id }) => results.get(id)?.pictures !== undefined)?.id
  return (
    <div className="gm-row">
      <div className="gm-name">
        <h3>{item.name}</h3>
        {item.by === undefined ? null : <p className="quiet type-label">{item.by}</p>}
      </div>
      {line.stops.map(({ id, name }, index) => {
        const result = results.get(id)
        if (result === undefined)
          return (
            <div key={id} className="gm-stop" data-empty>
              <span className="gm-frame" />
              <span className="visually-hidden">
                {name}: {index < furthest ? 'nothing was kept' : 'not yet'}
              </span>
            </div>
          )
        const under = underStop(item, id, { result, isLive, now })
        return (
          <button
            key={id}
            type="button"
            className="gm-stop"
            data-kind={under?.kind}
            data-last={id === reached || undefined}
            aria-expanded={open === id}
            onClick={() => onOpen(open === id ? null : id)}
          >
            <span className="gm-frame">
              {result.pictures ? (
                <StopPicture pictures={result.pictures} chosen={result.chosen} urlOf={urlOf} />
              ) : (
                <span className="gm-words">{result.words ?? (result.now ? '' : name)}</span>
              )}
            </span>
            <Caption under={under} stop={name} />
          </button>
        )
      })}
    </div>
  )
}
