import { ImageOff } from 'lucide-react'
import { useEffect, useRef } from 'react'
import type { Moment } from '../../../shared/audition/cueSheet'
import { handsFree } from './handsFree'
import type { DeskState } from './soundsDesk'

/**
 * The moment itself (docs/specs/010-audition/audition.md, Sounds): its film starts with every sound at the frame that is
 * heard, and a ring marks the place. Without motion the picture stands still, and the ring with it.
 */

const wantsStillness = () => matchMedia('(prefers-reduced-motion: reduce)').matches

type Props = {
  readonly moment: Moment
  readonly urlOf: (path: string) => string | null
  readonly sounding: DeskState['sounding']
  readonly onPress: () => void
}

export const MomentPicture = ({ moment, urlOf, sounding, onPress }: Props) => {
  const film = useRef<HTMLVideoElement>(null)
  const { picture } = moment
  const heardAt = picture?.at ?? 0
  const since = sounding !== null && sounding.seconds > 0 ? sounding.since : null
  const pictureUrl = picture === undefined ? null : urlOf(picture.src)
  const filmUrl = picture?.film === undefined ? null : urlOf(picture.film)

  useEffect(() => {
    if (film.current === null || since === null || wantsStillness()) return
    film.current.currentTime = heardAt
    // A film that may not start leaves its picture standing.
    void film.current.play().catch(() => undefined)
  }, [since, heardAt])

  return (
    <figure className="moment-picture">
      <button
        type="button"
        aria-label={picture?.alt ?? `${moment.name}, no picture yet`}
        {...handsFree}
        onClick={onPress}
      >
        {pictureUrl === null ? (
          <span className="no-picture">
            <ImageOff aria-hidden />
            <b>No picture yet</b>
            <span>{moment.when}</span>
          </span>
        ) : filmUrl === null ? (
          <img src={pictureUrl} alt="" width={800} height={600} />
        ) : (
          <video
            ref={film}
            src={filmUrl}
            poster={pictureUrl}
            muted
            playsInline
            preload="auto"
            width={800}
            height={600}
          />
        )}
        {since !== null && picture?.where ? (
          <span
            key={since}
            className="ring"
            style={{ left: `${picture.where.x * 100}%`, top: `${picture.where.y * 100}%` }}
            aria-hidden
          />
        ) : null}
      </button>
    </figure>
  )
}
