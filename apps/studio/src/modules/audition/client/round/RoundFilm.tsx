import { Play } from 'lucide-react'
import { useEffect, useRef, useSyncExternalStore } from 'react'
import { handsFree } from '../handsFree'
import type { RoundPlayer } from './roundPlayer'
import { RoundWords } from './roundWords'

/** The round as it was filmed: a ring where each sound comes from, and the narrator's words under it. */

/** Below this height a name stands over its ring, as under it there is no room. */
const LOW = 0.72
const NAME_KEEPS_IN = { least: 20, most: 80 } as const

type Props = {
  readonly player: RoundPlayer
  readonly film: string
  readonly nameOf: (moment: string) => string
  /** Who says the lines. */
  readonly narrator: string | undefined
}

export const RoundFilm = ({ player, film, nameOf, narrator }: Props) => {
  const { isPlaying, heard, saying } = useSyncExternalStore(player.listen, player.get)
  const video = useRef<HTMLVideoElement>(null)

  useEffect(() => {
    player.attach(video.current)
    return () => player.attach(null)
  }, [player])

  const placed = heard.flatMap(({ id, moment, hit }) =>
    hit.where === undefined ? [] : [{ id, moment, where: hit.where }],
  )
  const last = placed.at(-1)

  return (
    <figure className="round-film">
      <button
        type="button"
        aria-label={isPlaying ? 'Hold the round' : 'Play the round'}
        {...handsFree}
        onClick={player.toggle}
      >
        <video ref={video} src={film} muted playsInline preload="auto" width={1500} height={938} />
        {placed.map(({ id, where }) => (
          <span
            key={id}
            className="ring"
            style={{ left: `${where.x * 100}%`, top: `${where.y * 100}%` }}
            aria-hidden
          />
        ))}
        {last === undefined ? null : (
          <span
            key={`name ${last.id}`}
            className="ring-name"
            data-above={last.where.y > LOW || undefined}
            style={{
              left: `${Math.min(NAME_KEEPS_IN.most, Math.max(NAME_KEEPS_IN.least, last.where.x * 100))}%`,
              top: `${last.where.y * 100}%`,
            }}
            aria-hidden
          >
            {nameOf(last.moment)}
          </span>
        )}
        {saying === null ? null : (
          <span className="round-caption">
            <b>{narrator ?? 'Narrator'}</b> {RoundWords.lineOf(saying)}
          </span>
        )}
        {isPlaying ? null : (
          <span className="round-play" aria-hidden>
            <Play />
          </span>
        )}
      </button>
    </figure>
  )
}
