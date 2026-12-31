import { X } from 'lucide-react'
import { useEffect, useId, useRef, useState } from 'react'
import { useSettle } from '../../../client/useSettle'
import { Chip, Pill } from '../../../design/controls'
import type { Item, Play, Rating, ShownLine } from '../../../shared/games/gamesApi'
import { ReportButton } from '../../reports/client/ReportEntry'
import { RATING_WORDS } from './boardWords'
import type { GamesClient } from './gamesClient'
import { PhotoToPlay } from './PhotoToPlay'
import { isOfNow, Playing, playOf, type Side, type Spot } from './playing'
import { SaidWords } from './SaidWords'

/** Two pictures to play (docs/specs/011-games/games.md, What a person can play): find what differs, judge it, go on. It
 *  covers the page, as the rows behind it show what is to be found. */

const HINT_MS = 5000

/** What a person has done with an item so far; kept while the page is open, so that closing it loses nothing. */
type Try = {
  readonly playing: Playing
  readonly rating: Rating | null
  readonly words: string
  /** What was heard of it last, to tell whether there is anything new to say. */
  readonly heard: string
}
export type Tries = Map<string, Try>

const saidIn = ({ rating, words, playing }: Omit<Try, 'heard'>): string =>
  JSON.stringify([rating, words.trim(), playing.wrong])

const beginning = (item: Item, play: Play): Try => {
  const last = item.said.findLast((one) => one.kind === 'verdict' && one.mine && isOfNow(one, play))
  const fresh = { playing: Playing.begin(play), rating: last?.rating ?? null, words: '' }
  return { ...fresh, heard: saidIn(fresh) }
}

const NUMBERS = 'None One Two Three Four Five Six Seven Eight Nine Ten Eleven Twelve'.split(' ')
const counted = (count: number) => NUMBERS[count] ?? String(count)

const whereabouts = ([x, y]: readonly [number, number, number]): string => {
  const [row, column] = [
    y < 33 ? 'top' : y < 67 ? 'middle' : 'bottom',
    x < 33 ? 'left' : x < 67 ? 'centre' : 'right',
  ]
  return `${row} ${column}`
}

/** An item with something to play, as the player has it before them: a newer one that is told meanwhile waits. */
type AtPlay = { readonly item: Item; readonly stop: string; readonly play: Play }

export const atPlay = (item: Item): AtPlay | null => {
  const found = playOf(item)
  return found && { item, ...found }
}

type Props = {
  readonly game: string
  readonly line: ShownLine
  readonly first: AtPlay
  readonly maySteer: boolean
  readonly now: Date
  readonly client: Pick<GamesClient, 'say' | 'takeBack' | 'fileUrl' | 'next'>
  readonly tries: Tries
  readonly onChanged: () => Promise<void>
  readonly onClose: () => void
}

/** The one after this, asked for while this one is played, with its pictures on their way. */
const useNext = ({ game, line, client }: Pick<Props, 'game' | 'line' | 'client'>, item: string) => {
  const asked = useRef<{ item: string; answer: ReturnType<GamesClient['next']> } | null>(null)
  const fetchPictures = (found: Awaited<ReturnType<GamesClient['next']>>): void => {
    const next = found.ok && found.value.item ? atPlay(found.value.item) : null
    for (const file of next?.play.files ?? []) new Image().src = client.fileUrl(game, file)
  }
  const ask = () => {
    if (asked.current?.item !== item) {
      const answer = client.next({ game, line: line.id, item })
      asked.current = { item, answer }
      void answer.then(fetchPictures)
    }
    return asked.current.answer
  }
  useEffect(() => void ask())
  return async () => {
    const answer = await ask()
    // One that failed is asked for anew at the next press.
    if (!answer.ok) asked.current = null
    return answer
  }
}

const Tally = ({ playing }: { readonly playing: Playing }) => {
  const found = playing.found.length - Playing.left(playing).length
  return (
    <span className="gm-tally type-label">
      {playing.found.map((after, place) => (
        <span
          key={`place-${String(place)}`}
          className="gm-tally-dot"
          data-found={after !== null || undefined}
          aria-hidden="true"
        />
      ))}
      {found} of {playing.found.length} found
    </span>
  )
}

const Judge = ({
  rating,
  words,
  isBusy,
  isHeard,
  onRate,
  onType,
  onSay,
}: {
  readonly rating: Rating | null
  readonly words: string
  readonly isBusy: boolean
  /** Whether all that is typed was heard. */
  readonly isHeard: boolean
  readonly onRate: (rating: Rating) => void
  readonly onType: (words: string) => void
  readonly onSay: () => void
}) => {
  const id = useId()
  return (
    <form
      className="gm-judge"
      onSubmit={(event) => {
        event.preventDefault()
        onSay()
      }}
    >
      <fieldset className="gm-some" aria-label="How is this one?">
        {(['good', 'so-so', 'bad'] as const).map((one) => (
          <Chip key={one} aria-pressed={rating === one} onClick={() => onRate(one)}>
            {RATING_WORDS[one]}
          </Chip>
        ))}
      </fieldset>
      <label className="visually-hidden" htmlFor={id}>
        What should the agents learn from it?
      </label>
      <input
        id={id}
        className="field gm-learn"
        type="text"
        autoComplete="off"
        maxLength={2000}
        placeholder="What should the agents learn from it?"
        value={words}
        onChange={(event) => onType(event.target.value)}
      />
      {words.trim() === '' || isHeard ? null : (
        <Pill type="submit" disabled={isBusy}>
          Say it
        </Pill>
      )}
    </form>
  )
}

export const PlayPairs = ({
  game,
  line,
  first,
  maySteer,
  now,
  client,
  tries,
  onChanged,
  onClose,
}: Props) => {
  const [walked, setWalked] = useState<readonly AtPlay[]>([first])
  const [index, setIndex] = useState(0)
  const { item, stop, play } = walked[index] ?? first
  const key = `${item.id}/${play.files[1]}`
  const [, redraw] = useState(0)
  const current = tries.get(key) ?? beginning(item, play)
  const { playing, rating, words } = current
  const [says, setSays] = useState('')
  const [isMarking, setIsMarking] = useState(false)
  const [hinted, setHinted] = useState<{ readonly place: number | null } | null>(null)
  const [missed, setMissed] = useState<{ side: Side; spot: Spot } | null>(null)
  // The page behind reads itself again by itself: going on does not wait for it.
  const { refusal, busy, settle } = useSettle(async () => void onChanged())
  const askNext = useNext({ game, line, client }, item.id)
  const dialog = useRef<HTMLDialogElement>(null)
  const began = useRef(0)
  const isLeaving = useRef(false)
  const [titleId, keysId] = [useId(), useId()]
  const isOver = Playing.isOver(playing)
  const toFind = Playing.left(playing).length

  useEffect(() => {
    const element = dialog.current
    began.current = performance.now()
    if (element && !element.open) element.showModal()
    return () => element?.close()
  }, [])
  useEffect(() => {
    if (hinted === null) return undefined
    const timer = setTimeout(() => setHinted(null), HINT_MS)
    return () => clearTimeout(timer)
  }, [hinted])

  const change = (to: Partial<Try>): Try => {
    const changed = { ...(tries.get(key) ?? current), ...to }
    tries.set(key, changed)
    redraw((count) => count + 1)
    return changed
  }

  /** Says what was not heard yet; whether nothing is left to say. */
  const say = async (attempt: Try): Promise<boolean> => {
    const said = saidIn(attempt)
    if (!maySteer || said === attempt.heard) return true
    const typed = attempt.words.trim()
    const isNothing = attempt.rating === null && typed === '' && attempt.playing.wrong.length === 0
    if (isNothing) return true
    const verdict = {
      kind: 'verdict' as const,
      stop,
      of: play.files[1],
      played: Playing.played(attempt.playing),
      ...(attempt.rating !== null && { rating: attempt.rating }),
      ...(typed !== '' && { words: typed }),
    }
    const place = { game, line: line.id, item: item.id }
    return settle(
      () => client.say(place, verdict),
      () => {
        change({ heard: said })
        setSays('Heard. The agents learn from it.')
      },
    )
  }

  const show = (to: number) => {
    setIndex(to)
    began.current = performance.now()
    setSays('')
    setIsMarking(false)
    setHinted(null)
    setMissed(null)
  }
  /** Goes on once all was said; what was refused stays here, with the reason. */
  const leave = async (go: () => unknown) => {
    if (isLeaving.current) return
    isLeaving.current = true
    if (await say(tries.get(key) ?? current)) await go()
    isLeaving.current = false
  }
  const goOn = async () => {
    if (index < walked.length - 1) return show(index + 1)
    const answer = await askNext()
    if (!answer.ok) return setSays(answer.error.error)
    const next = answer.value.item && atPlay(answer.value.item)
    if (!next) return setSays('There is no other one that you have not judged.')
    setWalked([...walked, next])
    return show(index + 1)
  }
  const close = () => {
    // What cannot be said now is kept while the page is open, so a second press may leave all the same.
    if (refusal !== undefined) onClose()
    else void leave(onClose)
  }

  const press = (side: Side, spot: Spot) => {
    setMissed(null)
    if (isMarking) {
      const { wrong } = change({ playing: Playing.mark(playing, play, side, spot) }).playing
      setSays(
        wrong.length > playing.wrong.length
          ? 'Marked. Press another spot, or a mark to take it away.'
          : 'That mark is gone.',
      )
      return
    }
    if (isOver) return
    const seconds = (performance.now() - began.current) / 1000
    const pressed = Playing.press(playing, play, spot, seconds)
    change({ playing: pressed.playing })
    if (pressed.became === 'missed') {
      setMissed({ side, spot })
      setSays('Not there.')
    } else if (pressed.became === 'again') setSays('You have that one already.')
    else {
      setHinted(null)
      const open = Playing.left(pressed.playing).length
      setSays(open === 0 ? 'All found.' : `Found. ${counted(open)} to go.`)
    }
  }
  const askHint = () => {
    const { playing: after, place } = Playing.hint(playing)
    change({ playing: after })
    setHinted({ place })
    const ring = place === null ? undefined : play.rings[place]
    if (ring) setSays(`One of them is inside the ring, ${whereabouts(ring)}.`)
  }
  const photo = {
    play,
    playing,
    hinted: hinted?.place ?? null,
    describedBy: keysId,
    onPress: press,
  }
  const { said } = line.items.find((one) => one.id === item.id) ?? item

  return (
    <dialog
      ref={dialog}
      className="gm-play"
      aria-labelledby={titleId}
      data-marking={isMarking || undefined}
      onCancel={(event) => {
        event.preventDefault()
        close()
      }}
    >
      <div className="gm-play-head">
        <h2 id={titleId}>{item.name}</h2>
        <Tally playing={playing} />
        <ReportButton dialog="A pair to play" />
        <button type="button" className="gm-play-close" aria-label="Close" onClick={close}>
          <X aria-hidden="true" className="inline-icon" />
        </button>
      </div>
      <div className="gm-play-stage">
        <div className="gm-play-photos" key={key} style={{ ['--ratio' as string]: play.ratio }}>
          {(['Original', 'Changed'] as const).map((name, at) => {
            const side: Side = at === 0 ? 0 : 1
            return (
              <PhotoToPlay
                key={name}
                {...photo}
                side={side}
                name={name}
                url={client.fileUrl(game, play.files[side])}
                missed={missed?.side === side ? missed.spot : null}
              />
            )
          })}
        </div>
      </div>
      <p id={keysId} className="visually-hidden">
        The arrow keys move a cross over the photo, with Shift in big steps. Enter presses there.
      </p>
      <div className="gm-play-foot">
        <output className="gm-play-says">
          {says ||
            (isOver
              ? ''
              : `Find ${counted(toFind).toLowerCase()} ${toFind === 1 ? 'difference' : 'differences'}. Press one on either photo.`)}
        </output>
        {refusal === undefined ? null : (
          <p className="row-refusal" role="alert">
            {refusal}
          </p>
        )}
        {isOver && maySteer ? (
          <Judge
            rating={rating}
            words={words}
            isBusy={busy}
            isHeard={saidIn(current) === current.heard}
            onRate={(one) => void say(change({ rating: one }))}
            onType={(typed) => change({ words: typed })}
            onSay={() => void say(change({}))}
          />
        ) : null}
        <div className="gm-play-presses">
          <Pill
            variant="quiet"
            disabled={index === 0}
            onClick={() => void leave(() => show(index - 1))}
          >
            Back
          </Pill>
          {isOver ? null : (
            <>
              <Pill onClick={askHint}>Hint</Pill>
              <Pill
                onClick={() => {
                  change({ playing: Playing.show(playing) })
                  setIsMarking(false)
                  setSays(`${counted(toFind)} left, in a dashed ring.`)
                }}
              >
                Show me
              </Pill>
            </>
          )}
          {maySteer ? (
            <Pill
              aria-pressed={isMarking}
              onClick={() => {
                setIsMarking(!isMarking)
                setSays(
                  isMarking
                    ? ''
                    : 'Press the spot that looked wrong, on the photo where you saw it.',
                )
              }}
            >
              Looked wrong here
            </Pill>
          ) : null}
          <Pill variant={isOver ? 'primary' : 'secondary'} onClick={() => void leave(goOn)}>
            Next
          </Pill>
        </div>
        {isOver ? (
          <SaidWords
            words={said.filter((one) => one.stop === stop && one.kind !== 'verdict')}
            mayTake={maySteer}
            now={now}
            onTakeBack={(word) => void settle(() => client.takeBack(game, word))}
          />
        ) : null}
      </div>
    </dialog>
  )
}
