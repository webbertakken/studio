import { useEffect, useRef } from 'react'
import type { CastingLine } from '../../../../shared/casting/castingApi'
import { handsFree } from '../handsFree'
import { glide } from '../stillness'
import { CastingWords } from './castingWords'

/** What is said once all ten were heard: how many were kept, and what was passed by though it fits best. */

type Props = {
  readonly kept: number
  readonly of: number
  /** How many the game would like at this moment. */
  readonly wish: number
  readonly passedBy: CastingLine['shortlist'][number] | null
  readonly onHear: (file: string) => void
}

export const After = ({ kept, of, wish, passedBy, onHear }: Props) => {
  const place = useRef<HTMLElement>(null)
  // On a phone it stands under the ten that were just played.
  useEffect(() => {
    place.current?.scrollIntoView?.({ block: 'nearest', behavior: glide() })
  }, [])
  return (
    <section ref={place} className="cast-notes" aria-label="After the ten">
      <h3>{kept === 0 ? 'None kept. What was missing?' : `You kept ${kept} of ${of}`}</h3>
      <p className="cast-quiet">
        {kept === 0
          ? 'Say it in a few words, and ten new ones are cast.'
          : `The game would like ${CastingWords.count(wish, 'sound')} here.`}
      </p>
      {passedBy === null ? null : (
        <p>
          You passed by{' '}
          <button
            type="button"
            className="cast-link"
            {...handsFree}
            onClick={() => onHear(passedBy.file)}
          >
            {passedBy.name}
          </button>
          , which fits the moment best of those you left.
        </p>
      )}
    </section>
  )
}
