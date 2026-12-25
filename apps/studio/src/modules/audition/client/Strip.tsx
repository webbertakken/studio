import { Check, Play } from 'lucide-react'
import { type KeyboardEvent, useEffect, useRef } from 'react'
import type { ChosenSound } from '../../../shared/audition/auditionApi'
import { handsFree } from './handsFree'
import type { MomentGroup } from './momentWords'
import type { Round } from './round/roundPlan'
import { glide } from './stillness'

/** The game as a strip of pictures: where the person is, what is settled, and any other moment in one press. */

type Props = {
  readonly rounds: readonly Pick<Round, 'id' | 'name'>[]
  /** The picture that stands for the game. */
  readonly cover: string | null
  readonly groups: readonly MomentGroup[]
  /** The moment that stands on the screen, or the round. */
  readonly here: string
  readonly choiceAt: (moment: string) => ChosenSound
  readonly urlOf: (path: string) => string | null
  readonly onOpen: (moment: string) => void
  readonly onRound: (round: string) => void
}

/** One stop for the keyboard, as a game has dozens of moments: the arrows go from one to the next. */
const walk = (event: KeyboardEvent<HTMLElement>) => {
  const by = { ArrowLeft: -1, ArrowRight: 1 }[event.key]
  if (by === undefined) return
  const places = [...event.currentTarget.querySelectorAll('button')]
  const here = places.findIndex((one) => one === document.activeElement)
  const next = places[here + by]
  if (here === -1 || next === undefined) return
  event.preventDefault()
  next.focus()
}

type RoundsProps = Pick<Props, 'rounds' | 'cover' | 'here' | 'onRound'>

/** The rounds come first, as everything is judged in them. */
const Rounds = ({ rounds, cover, here, onRound }: RoundsProps) => (
  <section aria-label="The round">
    <h2>The round</h2>
    <ol>
      {rounds.map(({ id, name }) => (
        <li key={id}>
          <button
            type="button"
            className="strip-round"
            aria-label={name}
            title={`${name} (B)`}
            aria-current={id === here || undefined}
            tabIndex={id === here ? 0 : -1}
            data-moment={id}
            {...handsFree}
            onClick={() => onRound(id)}
          >
            {cover === null ? (
              <span className="list-blank" />
            ) : (
              <img src={cover} alt="" width={56} height={42} />
            )}
            <Play aria-hidden />
          </button>
        </li>
      ))}
    </ol>
  </section>
)

export const Strip = (props: Props) => {
  const { rounds, cover, groups, here, choiceAt, urlOf, onOpen, onRound } = props
  const strip = useRef<HTMLElement>(null)

  useEffect(() => {
    const place = strip.current?.querySelector<HTMLElement>(`[data-moment="${here}"]`)
    if (!place || strip.current === null) return
    strip.current.scrollTo?.({
      left: place.offsetLeft - strip.current.clientWidth / 2 + place.clientWidth / 2,
      behavior: glide(),
    })
  }, [here])

  return (
    <nav className="strip" ref={strip} aria-label="Moments of the game">
      <div
        className="strip-line"
        role="toolbar"
        aria-label="Moments"
        tabIndex={-1}
        onKeyDown={walk}
      >
        {rounds.length === 0 ? null : (
          <Rounds rounds={rounds} cover={cover} here={here} onRound={onRound} />
        )}
        {groups.map(({ id, name, moments }) => (
          <section key={id} aria-label={name}>
            <h2>
              {name}
              <small>
                {moments.filter((one) => choiceAt(one.id).settled).length} of {moments.length}
              </small>
            </h2>
            <ol>
              {moments.map((one) => {
                const { settled, pool } = choiceAt(one.id)
                const picture = one.picture === undefined ? null : urlOf(one.picture.src)
                return (
                  <li key={one.id}>
                    <button
                      type="button"
                      aria-label={settled ? `${one.name}, settled` : one.name}
                      title={one.name}
                      aria-current={one.id === here || undefined}
                      tabIndex={one.id === here ? 0 : -1}
                      data-moment={one.id}
                      data-done={settled || undefined}
                      data-some={(pool.length > 0 && !settled) || undefined}
                      {...handsFree}
                      onClick={() => onOpen(one.id)}
                    >
                      {picture === null ? (
                        <span className="strip-name" aria-hidden>
                          {one.name}
                        </span>
                      ) : (
                        <img src={picture} alt="" loading="lazy" width={56} height={42} />
                      )}
                      {settled ? <Check aria-hidden /> : null}
                    </button>
                  </li>
                )
              })}
            </ol>
          </section>
        ))}
      </div>
    </nav>
  )
}
