import { ImageOff } from 'lucide-react'
import { useEffect, useRef } from 'react'
import type { Moment } from '../../../shared/audition/cueSheet'
import { handsFree } from './handsFree'
import type { RoundPlace } from './momentWords'
import type { DeskState } from './soundsDesk'
import { wantsStillness } from './stillness'

/**
 * The moment itself (docs/specs/010-audition/audition.md, Sounds): its film starts with every sound at the frame that is
 * heard, and a ring marks the place. It is shown close by, or in the round it was filmed in, where each sound meets the
 * next place the moment has. Without motion the picture stands still, and the ring with it.
 */

/** How long the round runs on from a place, so that what follows is seen as well. */
const ROUND_RUNS_MS = 1500

export type PictureView = 'near' | 'round'
const VIEWS = { near: 'Close by', round: 'In the round' } as const

type Props = {
  readonly moment: Moment
  readonly round: readonly RoundPlace[]
  readonly view: PictureView
  readonly onView: (view: PictureView) => void
  readonly urlOf: (path: string) => string | null
  readonly sounding: DeskState['sounding']
  readonly onPress: () => void
}

const Views = ({ view, onView }: Pick<Props, 'view' | 'onView'>) => (
  <fieldset className="picture-views" aria-label="How the moment is shown">
    {(['near', 'round'] as const).map((one) => (
      <button
        key={one}
        type="button"
        aria-pressed={view === one}
        {...handsFree}
        onClick={() => onView(one)}
      >
        {VIEWS[one]}
      </button>
    ))}
  </fieldset>
)

type Shown = {
  readonly film: string | null
  readonly still: string | null
  readonly at: number
  readonly where: { readonly x: number; readonly y: number } | undefined
}

type UrlOf = Props['urlOf']

const inRound = ({ film, at, where }: RoundPlace, urlOf: UrlOf): Shown => ({
  film: urlOf(film),
  still: null,
  at,
  where,
})

const closeBy = ({ picture }: Moment, urlOf: UrlOf): Shown =>
  picture === undefined
    ? { film: null, still: null, at: 0, where: undefined }
    : {
        film: picture.film === undefined ? null : urlOf(picture.film),
        still: urlOf(picture.src),
        at: picture.at ?? 0,
        where: picture.where,
      }

/** What is on it, for who does not see it; a picture that is not here yet is not described. */
const nameOf = ({ name, when, picture }: Moment, { film, still }: Shown): string =>
  film === null && still === null ? `${name}, no picture yet: ${when}` : (picture?.alt ?? name)

const percent = (part: number) => `${part * 100}%`

export const MomentPicture = (props: Props) => {
  const { moment, round, view, onView, urlOf, sounding, onPress } = props
  const film = useRef<HTMLVideoElement>(null)
  const place = view === 'round' ? round[(sounding?.turn ?? 0) % Math.max(1, round.length)] : null
  const isInRound = Boolean(place)
  const shown = place ? inRound(place, urlOf) : closeBy(moment, urlOf)
  const since = sounding !== null && sounding.seconds > 0 ? sounding.since : null
  const [left, top] = [percent(shown.where?.x ?? 0.5), percent(shown.where?.y ?? 0.5)]
  // A picture fills its row and is cut to it: by its own place, so that the place stays in sight and under its ring.
  const style = { objectPosition: `${left} ${top}` }

  // The round stands at the place before anything is heard; close by, the poster does.
  useEffect(() => {
    if (film.current !== null && isInRound && since === null) film.current.currentTime = shown.at
  }, [isInRound, since, shown.at])

  useEffect(() => {
    const playing = film.current
    if (playing === null || since === null) return undefined
    if (wantsStillness()) {
      if (isInRound) playing.currentTime = shown.at
      return undefined
    }
    playing.currentTime = shown.at
    // A film that may not start leaves its picture standing.
    void playing.play().catch(() => undefined)
    if (!isInRound) return undefined
    const timer = setTimeout(() => playing.pause(), ROUND_RUNS_MS)
    return () => clearTimeout(timer)
  }, [since, shown.at, isInRound])

  return (
    <figure className="moment-picture" data-far={isInRound || undefined}>
      <button type="button" aria-label={nameOf(moment, shown)} {...handsFree} onClick={onPress}>
        {shown.film !== null ? (
          <video
            key={shown.film}
            ref={film}
            src={shown.film}
            style={style}
            {...(shown.still === null ? {} : { poster: shown.still })}
            muted
            playsInline
            preload="auto"
            width={800}
            height={600}
          />
        ) : shown.still !== null ? (
          <img src={shown.still} alt="" width={800} height={600} style={style} />
        ) : (
          <span className="no-picture">
            <ImageOff aria-hidden />
            <b>No picture yet</b>
            <span>{moment.when}</span>
          </span>
        )}
        {since !== null && shown.where ? (
          <span key={since} className="ring" style={{ left, top }} aria-hidden />
        ) : null}
      </button>
      {round.length > 0 ? <Views view={view} onView={onView} /> : null}
    </figure>
  )
}
