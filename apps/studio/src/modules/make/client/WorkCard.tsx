// A work as a card (information-architecture.md, Make: nothing open): its picture at 3:2, its title and what is known of
// it. What holds the card opens or picks the work.
import type { ReactNode } from 'react'
import type { PlaygroundImage } from '../../../shared/types/playground'
import { FacePicture } from '../../library/client/assets'
import type { Faces } from './faces'

/** A picture of the thread, small where the studio keeps it small. */
export const PictureFace = ({
  picture,
  faces,
}: {
  picture: PlaygroundImage | undefined
  faces: Faces
}) => {
  if (!picture?.picturePath) return <span className="tile-glyph" />
  const small = faces.get(picture.id)
  return (
    <FacePicture
      item={{
        id: small?.id ?? picture.id,
        kind: 'picture',
        wantsPoster: small?.wantsPoster ?? false,
      }}
      face={small?.face ?? picture.picturePath}
      width={picture.width ?? 512}
      height={picture.height ?? 512}
    />
  )
}

export const WorkCard = ({
  face,
  mark,
  title,
  detail,
}: {
  face: ReactNode
  mark?: ReactNode
  title: string
  detail: string
}) => (
  <>
    <span className="work-card-face">
      {face}
      {mark}
    </span>{' '}
    <span className="work-card-title">{title}</span>{' '}
    <span className="work-card-detail quiet type-label">{detail}</span>
  </>
)
