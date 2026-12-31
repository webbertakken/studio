import type { Result } from '../../../shared/games/gamesApi'

/** How wide the frame of a stop is for its height (games.css, .gm-frame). */
const FRAME = 8 / 5

type Picture = NonNullable<Result['pictures']>[number]

const Rings = ({ rings }: { readonly rings: NonNullable<Picture['rings']> }) =>
  rings.map(([x, y, r]) => (
    <span
      key={`${x}-${y}`}
      className="gm-ring"
      style={{ left: `${x}%`, top: `${y}%`, width: `${r * 2}%` }}
    />
  ))

/** The pictures of a stop in one frame: one alone, or up to six side by side. One with rings is shown whole, so that no
 *  ring falls outside what is seen. */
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
    {pictures.map(({ file, alt = '', ratio = FRAME, rings = [] }, index) => {
      const image = <img src={urlOf(file)} alt={alt} loading="lazy" decoding="async" />
      return (
        <span
          key={`${file}-${index}`}
          className="gm-tile"
          data-fell={chosen !== undefined && chosen !== index ? '' : undefined}
        >
          {rings.length === 0 ? (
            image
          ) : (
            <span className="gm-whole" style={{ ['--ratio' as string]: ratio }}>
              {image}
              <Rings rings={rings} />
            </span>
          )}
        </span>
      )
    })}
  </span>
)
