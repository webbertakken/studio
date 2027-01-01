// The maker's pictures to choose one from (information-architecture.md, Make: nothing open): what Edit opens, and what a
// drawing or a 3D model starts from.
import { Link } from '@tanstack/react-router'
import { ago } from '../../../client/time'
import { SectionHeading } from '../../../design/controls'
import type { PlaygroundImage } from '../../../shared/types/playground'
import { clauseOf } from '../../library/client/assets'
import type { Faces } from './faces'
import { faceOf, titleOf, workInFocus, worksOf } from './thread'
import { PictureFace, WorkCard } from './WorkCard'

/** How many works stand here; the Library finds the rest. */
const WORKS_SHOWN = 12

export const PictureChoice = ({
  title,
  hint,
  images,
  faces,
  chosenId,
  onPick,
  now,
}: {
  title: string
  /** What works best, for a mode that is particular about its picture. */
  hint?: string
  images: ReadonlyArray<PlaygroundImage>
  faces: Faces
  chosenId?: string | undefined
  onPick: (imageId: string) => void
  now: Date
}) => {
  const works = worksOf(images)
  const chosen = workInFocus(works, chosenId)
  const shown = works
    .flatMap((work) => {
      const picture = faceOf(work)
      return picture ? [{ work, picture }] : []
    })
    .slice(0, WORKS_SHOWN)
  if (shown.length === 0) return null
  return (
    <section aria-labelledby="picture-choice">
      <SectionHeading
        id="picture-choice"
        action={
          <Link className="text-link" to="/library" search={{ kind: 'picture' }}>
            Library
          </Link>
        }
      >
        {title}
      </SectionHeading>
      {hint ? <p className="picture-choice-hint quiet">{hint}</p> : null}
      <ul className="work-cards">
        {shown.map(({ work, picture }) => (
          <li key={work.rootId}>
            <button
              type="button"
              className="work-card"
              aria-pressed={work === chosen}
              onClick={() => onPick(picture.id)}
            >
              <WorkCard
                face={<PictureFace picture={picture} faces={faces} />}
                title={clauseOf(titleOf(work))}
                detail={
                  work.versions.length > 1
                    ? `${work.versions.length} versions · ${ago(picture.createdAt, now)}`
                    : ago(picture.createdAt, now)
                }
              />
            </button>
          </li>
        ))}
      </ul>
    </section>
  )
}
