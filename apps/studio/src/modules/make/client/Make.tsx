// Make (information-architecture.md, Make): the version in focus on a lit stage, the versions
// beside it, the work's title and facts under it with Download, and the composer floating beneath.
// With nothing in focus the composer stands alone and starts a new picture. The room takes its light
// from the version in focus, else from the newest picture.
import { Download } from 'lucide-react'
import { ago } from '../../../client/time'
import { StateWord } from '../../../design/controls'
import { useRoom } from '../../../design/useRoom'
import { localModelOf } from '../../../shared/hosted/routes'
import type { ModelRole } from '../../../shared/types/modelRoles'
import { Pace } from '../../../shared/types/pace'
import type { PlaygroundImage } from '../../../shared/types/playground'
import { SendToReview } from '../../review/client/SendToReview'
import type { PictureParameters } from './pictureOptions'
import type { PlaygroundApi } from './playgroundApi'
import { againOfPicture } from './RunAgain'
import { RunFailed } from './RunFailed'
import { RunProgress } from './RunProgress'
import { faceOf, titleOf, versionInFocus, versionNumberOf, workInFocus, worksOf } from './thread'
import { priceWords, Versions, WorkComposer } from './Work'
import { WorkTitle } from './WorkTitle'

type MakeProps = {
  readonly images: ReadonlyArray<PlaygroundImage>
  readonly chosenId: string | undefined
  readonly defaults: Readonly<Record<ModelRole, string | null>>
  readonly api: PlaygroundApi
  /** The parameters of the models the roles run, behind the composer's Options. */
  readonly parameters?: PictureParameters
  readonly onPick: (imageId: string) => void
  readonly onStarted: (image: PlaygroundImage) => Promise<void>
  /** Leaves the work in focus, so that the composer starts a new picture. */
  readonly onNew: () => void
  /** Reads the thread again, after a failed run was run again. */
  readonly onChanged: () => Promise<void>
  /** How fast the machines work now. */
  readonly pace?: Pace
  readonly now: Date
}

const StageArt = ({
  image,
  api,
  onChanged,
  pace,
  now,
}: { image: PlaygroundImage; pace: Pace } & Pick<MakeProps, 'api' | 'onChanged' | 'now'>) => {
  if (image.status === 'failed') {
    return (
      <RunFailed
        key={image.id}
        error={image.error}
        again={againOfPicture(image, api, now)}
        onChanged={onChanged}
      />
    )
  }
  if (!image.picturePath || image.status !== 'done') {
    return (
      <div className="stage-art stage-empty">
        {image.status === 'pending' && image.route === 'local' ? (
          <RunProgress
            startedAt={image.startedAt}
            model={localModelOf(image.modelId)}
            pace={pace}
            now={now}
          />
        ) : (
          <output>
            <StateWord state="running">Making it</StateWord>
          </output>
        )}
      </div>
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
  onPick,
  onStarted,
  onNew,
  onChanged,
  pace = Pace.unknown,
  now,
}: MakeProps) => {
  const works = worksOf(images)
  const work = workInFocus(works, chosenId)
  const focus = work ? versionInFocus(work, chosenId) : undefined
  const lit = focus ?? works.map(faceOf).find((face) => face !== undefined)
  useRoom(lit?.status === 'done' ? lit.picturePath : null)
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
      {work && focus ? (
        <div className="make-body">
          {work.versions.length > 1 ? (
            <Versions work={work} current={focus.id} onPick={onPick} />
          ) : null}
          <section className="stage" aria-labelledby="make-title">
            <StageArt image={focus} api={api} onChanged={onChanged} pace={pace} now={now} />
            <div className="stage-bar">
              <WorkTitle id="make-title" work={work} version={focus} facts={facts.join(' · ')} />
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
          </section>
        </div>
      ) : null}
      <div className="make-composer">
        <WorkComposer
          work={work}
          focus={focus}
          defaults={defaults}
          api={api}
          {...(parameters ? { parameters } : {})}
          pace={pace}
          onStarted={onStarted}
          onNew={onNew}
          now={now}
        />
      </div>
    </div>
  )
}
