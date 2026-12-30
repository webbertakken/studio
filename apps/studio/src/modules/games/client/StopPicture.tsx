import type { Result } from '../../../shared/games/gamesApi'

/** How wide the frame of a stop is for its height (games.css, .gm-frame). */
const FRAME = 8 / 5

type Picture = NonNullable<Result['pictures']>[number]

/** The pictures of a stop in one frame: one alone, or up to six side by side, with rings where something is to be seen. */
export const StopPicture = ({
  pictures,
  chosen,
  urlOf,
}: {
  readonly pictures: readonly Picture[]
  readonly chosen?: number | undefined
  readonly urlOf: (file: string) => string
}) => (
  <span className="gm-mosaic" data-count={pictures.length}>
    {pictures.map(({ file, alt = '', ratio = FRAME, rings = [] }, index) => (
      <span
        key={`${file}-${index}`}
        className="gm-tile"
        data-fell={chosen !== undefined && chosen !== index ? '' : undefined}
      >
        <img src={urlOf(file)} alt={alt} loading="lazy" decoding="async" />
        {rings.length === 0 ? null : (
          <span
            className="gm-rings"
            style={{ aspectRatio: ratio, [ratio <= FRAME ? 'width' : 'height']: '100%' }}
          >
            {rings.map(([x, y, r]) => (
              <span
                key={`${x}-${y}`}
                className="gm-ring"
                style={{ left: `${x}%`, top: `${y}%`, width: `${r * 2}%` }}
              />
            ))}
          </span>
        )}
      </span>
    ))}
  </span>
)
