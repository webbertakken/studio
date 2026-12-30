import { Check, Play } from 'lucide-react'
import { type KeyboardEvent, useEffect, useRef } from 'react'
import { type MomentStanding, STANDING_WORDS, StandingMark } from './casting/StandingMark'
import { handsFree } from './handsFree'
import type { MomentGroup } from './momentWords'
import type { Round } from './round/roundPlan'
import { glide } from './stillness'

/** The game as a strip of pictures: where the person is, what is settled, and any other moment in one press. */

/** Whether anything was chosen at a moment, and whether it stands. */
export type MomentState = 'open' | 'some' | 'settled' | MomentStanding

const named = (name: string, state: MomentState): string => {
  if (state === 'open' || state === 'some') return name
  return `${name}, ${state === 'settled' ? 'settled' : STANDING_WORDS[state]}`
}

type Props = {
  readonly rounds: readonly Pick<Round, 'id' | 'name'>[]
  /** The picture that stands for the game. */
  readonly cover: string | null
  readonly groups: readonly MomentGroup[]
  /** The moment that stands on the screen, or the round. */
  readonly here: string
  readonly stateOf: (moment: string) => MomentState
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
  const { rounds, cover, groups, here, stateOf, urlOf, onOpen, onRound } = props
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
                {moments.filter((one) => ['settled', 'done'].includes(stateOf(one.id))).length} of{' '}
                {moments.length}
              </small>
            </h2>
            <ol>
              {moments.map((one) => {
                const state = stateOf(one.id)
                const settled = state === 'settled' || state === 'done'
                const standing =
                  state === 'open' || state === 'some' || state === 'settled' ? null : state
                const picture = one.picture === undefined ? null : urlOf(one.picture.src)
                return (
                  <li key={one.id}>
                    <button
                      type="button"
                      aria-label={named(one.name, state)}
                      title={named(one.name, state)}
                      aria-current={one.id === here || undefined}
                      tabIndex={one.id === here ? 0 : -1}
                      data-moment={one.id}
                      data-done={settled || undefined}
                      data-some={state === 'some' || undefined}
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
                      {standing === null ? null : <StandingMark standing={standing} />}
                      {state === 'settled' ? <Check aria-hidden /> : null}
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
