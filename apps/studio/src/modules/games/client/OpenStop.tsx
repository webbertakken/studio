import { useId, useState } from 'react'
import { useSettle } from '../../../client/useSettle'
import { Chip, Pill } from '../../../design/controls'
import type {
  Item,
  Line,
  NewWord,
  Place,
  Reach,
  Result,
  Take,
} from '../../../shared/games/gamesApi'
import { aboutTime, since } from './boardWords'
import type { GamesClient } from './gamesClient'
import { SaidWords } from './SaidWords'
import { StopPicture } from './StopPicture'

/** A stop that was opened (games.md, Before the press and after it): what else could stand there, and a person's word. */

const madeBy = ({ by, at }: Take, now: Date): string =>
  [by, at === undefined ? undefined : since(at, now).slice(6)].filter(Boolean).join(', ')

const Takes = ({
  place,
  picked,
  urlOf,
  now,
  onPick,
}: {
  readonly place: Place
  readonly picked: string | null
  readonly urlOf: (file: string) => string
  readonly now: Date
  readonly onPick: (take: string) => void
}) => (
  <ul className="gm-takes" aria-label={place.name}>
    {place.takes.map((take) => {
      const stands = take.id === place.stands
      return (
        <li key={take.id}>
          <button
            type="button"
            aria-pressed={picked === null ? stands : picked === take.id}
            onClick={() => onPick(take.id)}
          >
            <img src={urlOf(take.file)} alt="" loading="lazy" />
            <span className="gm-take-name">{take.name}</span>
          </button>
          <p className="quiet type-label">
            {stands ? 'Stands there now' : madeBy(take, now)}
            {take.why === undefined ? '' : `${stands || madeBy(take, now) ? '. ' : ''}${take.why}`}
          </p>
        </li>
      )
    })}
  </ul>
)

/** What lies at a stop where nothing else could stand: its pictures large, and what was found of it. */
const Large = ({
  result,
  urlOf,
}: {
  readonly result: Result | undefined
  readonly urlOf: (file: string) => string
}) =>
  result?.pictures ? (
    <div className="gm-large">
      <StopPicture pictures={result.pictures} chosen={result.chosen} urlOf={urlOf} />
    </div>
  ) : null

const REACH_WORDS = {
  item: 'For this one',
  line: 'For all from now on',
} as const satisfies Record<Reach, string>

/** What was typed at each stop and not said yet. */
export type Drafts = Map<string, string>

const Wish = ({
  line,
  isBusy,
  drafts,
  draftKey,
  onSay,
}: {
  readonly line: Line
  readonly isBusy: boolean
  readonly drafts: Drafts
  readonly draftKey: string
  /** Says it, and calls back once it was heard. */
  readonly onSay: (words: string, reach: Reach, heard: () => void) => void
}) => {
  const [words, setWords] = useState(drafts.get(draftKey) ?? '')
  const keep = (typed: string) => {
    drafts.set(draftKey, typed)
    setWords(typed)
  }
  const [reach, setReach] = useState<Reach>('item')
  const id = useId()
  const hasWords = words.trim() !== ''
  // What is typed on while it was on its way was not said, and stays.
  const say = () =>
    onSay(words.trim(), reach, () => {
      if (drafts.get(draftKey) === words) drafts.delete(draftKey)
      setWords((typed) => (typed === words ? '' : typed))
    })
  return (
    <form
      onSubmit={(event) => {
        event.preventDefault()
        if (hasWords) say()
      }}
    >
      <div className="composer gm-wish">
        <label className="visually-hidden" htmlFor={id}>
          Say what should differ
        </label>
        <textarea
          id={id}
          className="composer-prompt"
          rows={1}
          maxLength={2000}
          placeholder="Or say what should differ"
          value={words}
          onChange={(event) => keep(event.target.value)}
          onKeyDown={(event) => {
            if (event.key !== 'Enter' || event.shiftKey || event.nativeEvent.isComposing) return
            event.preventDefault()
            event.currentTarget.form?.requestSubmit()
          }}
        />
        {hasWords ? (
          <div className="composer-bar">
            {(['item', 'line'] as const).map((one) => (
              <Chip key={one} aria-pressed={reach === one} onClick={() => setReach(one)}>
                {REACH_WORDS[one]}
              </Chip>
            ))}
            <span className="composer-go">
              <Pill variant="primary" type="submit" disabled={isBusy}>
                Say it
              </Pill>
            </span>
          </div>
        ) : null}
      </div>
      {hasWords && line.wish ? (
        <p className="gm-follows">
          {line.wish.says} <b>{aboutTime(line.wish.seconds)}</b>
        </p>
      ) : null}
    </form>
  )
}

const Places = ({
  places,
  current,
  onShow,
}: {
  readonly places: readonly Place[]
  readonly current: Place
  readonly onShow: (place: string) => void
}) =>
  places.length < 2 ? null : (
    <fieldset className="gm-places" aria-label="Places">
      {places.map(({ id, name }) => (
        <Chip key={id} aria-pressed={id === current.id} onClick={() => onShow(id)}>
          {name}
        </Chip>
      ))}
    </fieldset>
  )

/** The take that was picked, and what follows from it before it is pressed. */
const Choice = ({
  take,
  line,
  isBusy,
  onUse,
}: {
  readonly take: Take
  readonly line: Line
  readonly isBusy: boolean
  /** Left out for a person who may only look. */
  readonly onUse?: (() => void) | undefined
}) => (
  <div className="gm-choice">
    <h4>{take.name}</h4>
    {take.cannot === undefined ? (
      <>
        {line.choice ? (
          <p className="gm-follows">
            {line.choice.says} <b>{aboutTime(line.choice.seconds)}</b>
          </p>
        ) : null}
        {onUse ? (
          <Pill variant="primary" disabled={isBusy} onClick={onUse}>
            Use this one
          </Pill>
        ) : null}
      </>
    ) : (
      <p className="gm-follows">It cannot stand there now: {take.cannot}</p>
    )}
  </div>
)

type Props = {
  readonly game: string
  readonly line: Line
  readonly item: Item
  readonly stop: string
  readonly maySteer: boolean
  readonly now: Date
  readonly client: Pick<GamesClient, 'say' | 'takeBack' | 'fileUrl'>
  readonly drafts: Drafts
  readonly onChanged: () => Promise<void>
}

export const OpenStop = ({
  game,
  line,
  item,
  stop,
  maySteer,
  now,
  client,
  drafts,
  onChanged,
}: Props) => {
  const result = item.results.find((one) => one.stop === stop)
  const places = result?.places ?? []
  const [placeId, setPlaceId] = useState<string | null>(null)
  const [picked, setPicked] = useState<string | null>(null)
  const { refusal, busy, settle } = useSettle(onChanged)
  const place = places.find((one) => one.id === placeId) ?? places[0]
  const take = place?.takes.find((one) => one.id === picked && one.id !== place.stands)
  const urlOf = (file: string) => client.fileUrl(game, file)
  const say = (word: NewWord, heard: () => void) =>
    void settle(() => client.say({ game, line: line.id, item: item.id }, word), heard)
  const choose = (placed: Place, chosen: Take) =>
    say({ kind: 'choice', stop, place: placed.id, take: chosen.id }, () => setPicked(null))
  const draftKey = [game, line.id, item.id, stop].join('/')
  const stopName = line.stops.find((one) => one.id === stop)?.name ?? stop

  return (
    <section className="gm-open" aria-label={`${item.name}: ${stopName}`}>
      <div className="gm-shown">
        {place ? (
          <>
            <Places
              places={places}
              current={place}
              onShow={(id) => {
                setPlaceId(id)
                setPicked(null)
              }}
            />
            <Takes place={place} picked={picked} urlOf={urlOf} now={now} onPick={setPicked} />
          </>
        ) : (
          <Large result={result} urlOf={urlOf} />
        )}
        {result?.words === undefined ? null : <p className="gm-found">{result.words}</p>}
      </div>
      <div className="gm-steer">
        {place && take ? (
          <Choice
            take={take}
            line={line}
            isBusy={busy}
            onUse={maySteer ? () => choose(place, take) : undefined}
          />
        ) : null}
        <SaidWords
          words={item.said.filter((one) => one.stop === stop || one.stop === null)}
          mayTake={maySteer}
          now={now}
          onTakeBack={(word) => void settle(() => client.takeBack(game, word))}
        />
        {maySteer ? (
          <Wish
            line={line}
            isBusy={busy}
            drafts={drafts}
            draftKey={draftKey}
            onSay={(words, reach, heard) =>
              say({ kind: 'wish', stop, words, reach, ...(place && { place: place.id }) }, heard)
            }
          />
        ) : null}
        {refusal === undefined ? null : (
          <p className="row-refusal" role="alert">
            {refusal}
          </p>
        )}
      </div>
    </section>
  )
}
