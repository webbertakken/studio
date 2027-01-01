// Make's SVG mode (information-architecture.md, Make: SVG): a picture turned into a drawing. The
// drawings run as a strip, the one that is open sits on the stage with Download, and one pill turns
// the chosen picture, or a picture of the maker's own, into a new drawing.
import { Download, PenTool } from 'lucide-react'
import { useState } from 'react'
import { ago } from '../../../client/time'
import { Chip, Pill, SectionHeading, StateWord } from '../../../design/controls'
import type { PlaygroundImage, PlaygroundSvg } from '../../../shared/types/playground'
import { clauseOf } from '../../library/client/assets'
import { loadPicture } from './editing/browser'
import { Faces } from './faces'
import { PictureChip } from './PictureChip'
import { PictureChoice } from './PictureChoice'
import type { PlaygroundApi } from './playgroundApi'
import { faceOf, titleOf, versionInFocus, workInFocus, worksOf } from './thread'

type SvgModeProps = {
  readonly drawings: ReadonlyArray<PlaygroundSvg>
  readonly images: ReadonlyArray<PlaygroundImage>
  readonly chosenId: string | undefined
  /** The drawing on the stage; none while a new one starts. */
  readonly runId: string | undefined
  readonly api: Pick<PlaygroundApi, 'draw'>
  readonly onPick: (imageId: string) => void
  readonly onRun: (drawingId: string) => void
  readonly onNew: () => void
  readonly onStarted: () => Promise<void>
  /** The small versions of the maker's pictures. */
  readonly faces?: Faces
  readonly now: Date
  /** Reads a picture's bytes through the member's session; a test hands its own. */
  readonly load?: (url: string) => Promise<Blob>
}

const drawingWords = (drawing: PlaygroundSvg) =>
  drawing.status === 'failed' ? 'failed' : drawing.status === 'done' ? 'landed' : 'running'

const DrawingStage = ({ drawing, now }: { drawing: PlaygroundSvg; now: Date }) => {
  if (drawing.status === 'failed') {
    return (
      <output className="stage-art stage-empty">
        <StateWord state="failed">This drawing failed</StateWord>
        <p className="quiet">{drawing.error ?? 'The run stopped without saying why.'}</p>
      </output>
    )
  }
  if (drawing.status !== 'done' || !drawing.drawingPath) {
    return (
      <output className="stage-art stage-empty">
        <StateWord state="running">Drawing</StateWord>
        <p className="quiet">Started {ago(drawing.createdAt, now)}; it lands here when done.</p>
      </output>
    )
  }
  return <img className="stage-art" src={drawing.drawingPath} alt="The drawing" />
}

const DrawingStrip = ({
  drawings,
  shownId,
  onRun,
}: {
  drawings: ReadonlyArray<PlaygroundSvg>
  shownId: string | undefined
  onRun: (drawingId: string) => void
}) => (
  <ol className="versions" aria-label="Drawings">
    {drawings.map((drawing, index) => (
      <li key={drawing.id}>
        <button
          type="button"
          className="version"
          aria-label={`Drawing ${drawings.length - index}, ${drawingWords(drawing)}`}
          aria-current={drawing.id === shownId ? 'true' : undefined}
          onClick={() => onRun(drawing.id)}
        >
          {drawing.drawingPath ? (
            <img src={drawing.drawingPath} alt="" loading="lazy" />
          ) : (
            <span className="version-mark">
              <StateWord state={drawing.status === 'failed' ? 'failed' : 'running'}>
                <span className="visually-hidden">{drawingWords(drawing)}</span>
              </StateWord>
            </span>
          )}
        </button>
      </li>
    ))}
  </ol>
)

export const SvgMode = ({
  drawings,
  images,
  chosenId,
  runId,
  api,
  onPick,
  onRun,
  onNew,
  onStarted,
  faces = Faces.none,
  now,
  load = loadPicture,
}: SvgModeProps) => {
  const [refusal, setRefusal] = useState<string | undefined>()
  const [busy, setBusy] = useState(false)
  const work = workInFocus(worksOf(images), chosenId)
  const focus = work ? versionInFocus(work, chosenId) : undefined
  // A running or failed version is not drawn: the drawing starts from the last version that landed.
  const picture = focus?.status === 'done' && focus.picturePath ? focus : work && faceOf(work)
  const shown = drawings.find((each) => each.id === runId)
  const draw = async (bytes: () => Promise<Blob>) => {
    setBusy(true)
    try {
      const result = await api.draw(await bytes())
      setRefusal(result.ok ? undefined : result.error.error)
      if (result.ok) {
        await onStarted()
        onRun(result.value.svg.id)
      }
    } catch {
      setRefusal('The picture could not be read; try again, or start from a file.')
    } finally {
      setBusy(false)
    }
  }
  return (
    <div className="make">
      {shown ? (
        <div className="make-body">
          {drawings.length > 1 ? (
            <DrawingStrip drawings={drawings} shownId={shown.id} onRun={onRun} />
          ) : null}
          <section className="stage" aria-labelledby="svg-title">
            <DrawingStage drawing={shown} now={now} />
            <div className="stage-bar">
              <div className="stage-title">
                <h2 className="type-title" id="svg-title">
                  Drawing
                </h2>
                <p className="quiet type-label">
                  {shown.modelId} · {ago(shown.createdAt, now)}
                </p>
              </div>
              {shown.drawingPath ? (
                <a
                  className="pill"
                  data-variant="secondary"
                  href={shown.drawingPath}
                  download={`drawing-${shown.id}.svg`}
                >
                  <Download className="pill-icon" aria-hidden="true" />
                  <span>Download</span>
                </a>
              ) : null}
            </div>
          </section>
        </div>
      ) : null}
      <div className="make-composer">
        <div className="composer">
          {refusal ? <output className="composer-refusal">{refusal}</output> : null}
          <div className="composer-bar">
            <PictureChip
              label="Draw a picture of your own"
              disabled={busy}
              onPicked={(picked) => void draw(async () => picked)}
            />
            {shown ? (
              <Chip icon={PenTool} onClick={onNew}>
                New drawing
              </Chip>
            ) : null}
            {picture ? null : <span className="quiet type-label">Choose a picture to draw.</span>}
            <span className="composer-go">
              <Pill
                variant="primary"
                icon={PenTool}
                meta="free"
                disabled={!picture || busy}
                onClick={() => {
                  if (picture?.picturePath) void draw(() => load(picture.picturePath ?? ''))
                }}
              >
                {work && picture ? `Draw “${clauseOf(titleOf(work))}”` : 'Draw it'}
              </Pill>
            </span>
          </div>
        </div>
      </div>
      <PictureChoice
        title="Draw one of your pictures"
        images={images}
        faces={faces}
        chosenId={chosenId}
        onPick={onPick}
        now={now}
      />
      {!shown && drawings.length > 0 ? (
        <section aria-labelledby="svg-history">
          <SectionHeading id="svg-history">Your drawings</SectionHeading>
          <DrawingStrip drawings={drawings} shownId={undefined} onRun={onRun} />
        </section>
      ) : null}
    </div>
  )
}
