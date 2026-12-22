// Make (information-architecture.md, Make): the version in focus on a lit stage, the versions
// beside it, the work's title and facts under it with Download, and the composer floating beneath.
// The room takes its light from the version in focus.
import { Download } from 'lucide-react'
import { ago } from '../../../client/time'
import { StateWord } from '../../../design/controls'
import { useRoom } from '../../../design/useRoom'
import type { ModelRole } from '../../../shared/types/modelRoles'
import type { PlaygroundImage } from '../../../shared/types/playground'
import { SendToReview } from '../../review/client/SendToReview'
import type { PictureParameters } from './pictureOptions'
import type { PlaygroundApi } from './playgroundApi'
import { titleOf, versionInFocus, versionNumberOf, workInFocus, worksOf } from './thread'
import { priceWords, Versions, WorkComposer } from './Work'

type MakeProps = {
  readonly images: ReadonlyArray<PlaygroundImage>
  readonly chosenId: string | undefined
  readonly defaults: Readonly<Record<ModelRole, string | null>>
  readonly api: PlaygroundApi
  /** The parameters of the models the roles run, behind the composer's Options. */
  readonly parameters?: PictureParameters
  /** The words of another work, to start a new picture with. */
  readonly startWith?: string | undefined
  readonly onPick: (imageId: string) => void
  readonly onStarted: (image: PlaygroundImage) => Promise<void>
  readonly now: Date
}

const StageArt = ({ image }: { image: PlaygroundImage | undefined }) => {
  if (!image) {
    return (
      <div className="stage-art stage-empty">
        <p className="type-title">Make your first picture.</p>
        <p className="quiet">Describe it below, or start from a picture of your own.</p>
      </div>
    )
  }
  if (image.status === 'failed') {
    return (
      <output className="stage-art stage-empty">
        <StateWord state="failed">This version failed</StateWord>
        <p className="quiet">{image.error ?? 'The run stopped without saying why.'}</p>
        <p className="quiet">Ask again below; the last picture that landed is still there.</p>
      </output>
    )
  }
  if (!image.picturePath || image.status !== 'done') {
    return (
      <output className="stage-art stage-empty">
        <StateWord state="running">Making this version</StateWord>
        <p className="quiet">It lands here when a machine is done with it.</p>
      </output>
    )
  }
  return (
    <img
      className="stage-art"
      src={image.picturePath}
      alt={image.prompt ?? 'Uploaded picture'}
      width={image.width ?? undefined}
      height={image.height ?? undefined}
    />
  )
}

export const Make = ({
  images,
  chosenId,
  defaults,
  api,
  parameters,
  startWith,
  onPick,
  onStarted,
  now,
}: MakeProps) => {
  const work = workInFocus(worksOf(images), chosenId)
  const focus = work ? versionInFocus(work, chosenId) : undefined
  useRoom(focus?.status === 'done' ? focus.picturePath : null)
  const facts =
    work && focus
      ? [
          `Version ${versionNumberOf(work, focus.id)} of ${work.versions.length}`,
          focus.modelId,
          focus.route === 'hosted'
            ? 'hosted'
            : focus.route === 'local'
              ? 'on a team machine'
              : null,
          ago(focus.createdAt, now),
          focus.role ? priceWords(focus.modelId, focus.role, focus.createdAt) : null,
        ].filter(Boolean)
      : []
  return (
    <div className="make">
      <div className="make-body">
        {work && work.versions.length > 1 ? (
          <Versions work={work} current={focus?.id} onPick={onPick} />
        ) : null}
        <section className="stage" aria-labelledby="make-title">
          <StageArt image={focus} />
          {work && focus ? (
            <div className="stage-bar">
              <div className="stage-title">
                <h2 className="type-title" id="make-title">
                  {titleOf(work)}
                </h2>
                <p className="quiet type-label">{facts.join(' · ')}</p>
              </div>
              {focus.status === 'done' && focus.picturePath ? (
                <span className="row-actions">
                  {focus.asset ? (
                    <SendToReview
                      key={focus.id}
                      asset={focus.asset}
                      title={focus.prompt ?? titleOf(work)}
                      model={focus.modelId}
                    />
                  ) : null}
                  <a className="pill" data-variant="secondary" href={focus.picturePath} download>
                    <Download className="pill-icon" aria-hidden="true" />
                    <span>Download</span>
                  </a>
                </span>
              ) : null}
            </div>
          ) : (
            <h2 className="visually-hidden" id="make-title">
              New picture
            </h2>
          )}
        </section>
      </div>
      <div className="make-composer">
        <WorkComposer
          work={work}
          focus={focus}
          defaults={defaults}
          api={api}
          {...(parameters ? { parameters } : {})}
          startWith={startWith}
          onStarted={onStarted}
          now={now}
        />
      </div>
    </div>
  )
}
