// One picture of a case. All pictures of a case share one zoom, so that their cuts line up; a press zooms in on the spot,
// twice and then four times, and back.
import { type MouseEvent, type ReactNode, useState } from 'react'
import { Pill } from '../../../../../design/controls'
import type { BenchBox } from '../../../../../shared/pictureBenchmark/pictureBenchmark'
import { pictureAddress } from './picturesApi'

export type Zoom = {
  readonly scale: number
  /** The spot that stays in its place, as shares of the picture. */
  readonly x: number
  readonly y: number
}

export const WHOLE: Zoom = { scale: 1, x: 0.5, y: 0.5 }

export const nextZoom = ({ scale }: Zoom, x: number, y: number): Zoom =>
  scale === 4 ? WHOLE : { scale: scale * 2, x, y }

/** The spot of the picture under a press at `offset` of a frame of `size`, as it is zoomed now. */
export const spotUnder = (offset: number, size: number, origin: number, scale: number): number =>
  Math.min(1, Math.max(0, origin + (offset - origin * size) / (size * scale)))

/** Where a share of the picture lies in its frame, as it is zoomed. */
const placeOf = (share: number, origin: number, scale: number): number =>
  (origin + (share - origin) * scale) * 100

/** The boxes over a picture, by the numbers of what was asked. Their lines stay as thin when it is zoomed. */
export const Boxes = ({
  boxes,
  zoom: { scale, x, y },
  marked,
}: {
  readonly boxes: readonly BenchBox[]
  readonly zoom: Zoom
  readonly marked?: string | undefined
}) =>
  boxes.map(({ id, box }, at) => (
    <span
      key={id}
      aria-hidden="true"
      className="pb-box"
      data-marked={id === marked || undefined}
      style={{
        left: `${placeOf(box.left, x, scale)}%`,
        top: `${placeOf(box.top, y, scale)}%`,
        width: `${(box.right - box.left) * scale * 100}%`,
        height: `${(box.bottom - box.top) * scale * 100}%`,
      }}
    >
      <span>{at + 1}</span>
    </span>
  ))

type FrameProps = {
  readonly file: string
  /** "Petrel on The quay at low tide". */
  readonly label: string
  readonly size: { readonly width: number; readonly height: number }
  readonly zoom: Zoom
  /** Another picture that lies over this one and zooms with it. */
  readonly over?: string | null
  /** Stays in its place, and is away while there is no picture. */
  readonly children?: ReactNode
}

/** A picture in the place that it takes, and a way to ask for it again when it did not come. */
export const Frame = ({ file, label, size, zoom, over = null, children }: FrameProps) => {
  const [lost, setLost] = useState<string | null>(null)
  const [tries, setTries] = useState(0)
  const { width, height } = size
  const again = () => {
    setTries(tries + 1)
    setLost(null)
  }
  return (
    <div className="pb-picture" style={{ aspectRatio: `${width} / ${height}` }}>
      {lost === file ? (
        <p className="pb-none" role="alert">
          It did not load.{' '}
          <Pill variant="quiet" onClick={again}>
            Try again
          </Pill>
        </p>
      ) : (
        <>
          <span
            className="pb-zoomed"
            style={{
              transform: `scale(${zoom.scale})`,
              transformOrigin: `${zoom.x * 100}% ${zoom.y * 100}%`,
            }}
          >
            <img
              src={`${pictureAddress(file)}${tries === 0 ? '' : `?try=${tries}`}`}
              alt={label}
              width={width}
              height={height}
              loading="lazy"
              decoding="async"
              draggable={false}
              onError={() => setLost(file)}
            />
            {over === null ? null : <img src={pictureAddress(over)} alt="" />}
          </span>
          {children}
        </>
      )}
    </div>
  )
}

type CasePictureProps = Pick<FrameProps, 'file' | 'label' | 'size' | 'zoom'> & {
  readonly boxes: readonly BenchBox[]
  /** The original, while it lies over the picture. */
  readonly original?: string | null
  /** Said in its corner, where it is not what the row says it is. */
  readonly mark?: string | undefined
  readonly onZoom: (zoom: Zoom) => void
}

export const CasePicture = ({
  file,
  label,
  size,
  boxes,
  original = null,
  mark,
  zoom,
  onZoom,
}: CasePictureProps) => {
  const press = (event: MouseEvent<HTMLButtonElement>) => {
    const frame = event.currentTarget.getBoundingClientRect()
    // A press by key has no spot, so it zooms to the one that is shown.
    const isPointed = event.detail > 0 && frame.width > 0 && frame.height > 0
    onZoom(
      nextZoom(
        zoom,
        isPointed ? spotUnder(event.clientX - frame.left, frame.width, zoom.x, zoom.scale) : zoom.x,
        isPointed ? spotUnder(event.clientY - frame.top, frame.height, zoom.y, zoom.scale) : zoom.y,
      ),
    )
  }
  return (
    <Frame file={file} label={label} size={size} zoom={zoom} over={original}>
      <Boxes boxes={boxes} zoom={zoom} />
      <button
        type="button"
        className="pb-zoom"
        data-zoomed={zoom.scale === 4 || undefined}
        aria-label={`${zoom.scale === 4 ? 'Zoom out of' : 'Zoom in on'} ${label}`}
        onClick={press}
      />
      {mark === undefined ? null : <span className="pb-mark">{mark}</span>}
    </Frame>
  )
}
