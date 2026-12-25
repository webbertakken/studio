import { Check } from 'lucide-react'
import { useEffect, useRef } from 'react'
import type { ChosenSound } from '../../../shared/audition/auditionApi'
import { handsFree } from './handsFree'
import type { MomentGroup } from './momentWords'

/** The game as a strip of pictures: where the person is, what is settled, and any other moment in one press. */

type Props = {
  readonly groups: readonly MomentGroup[]
  readonly here: string
  readonly choiceAt: (moment: string) => ChosenSound
  readonly urlOf: (path: string) => string | null
  readonly onOpen: (moment: string) => void
}

export const Strip = ({ groups, here, choiceAt, urlOf, onOpen }: Props) => {
  const strip = useRef<HTMLElement>(null)

  useEffect(() => {
    const place = strip.current?.querySelector<HTMLElement>(`[data-moment="${here}"]`)
    if (!place || strip.current === null) return
    strip.current.scrollTo?.({
      left: place.offsetLeft - strip.current.clientWidth / 2 + place.clientWidth / 2,
      behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth',
    })
  }, [here])

  return (
    <nav className="strip" ref={strip} aria-label="Moments of the game">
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
    </nav>
  )
}
