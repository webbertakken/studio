// Make's SVG mode (information-architecture.md, Make: SVG): a picture turned into a drawing. The
// drawings run as the versions strip, the one in focus sits on the stage with Download, and one
// pill turns the picture in focus, or a picture of the maker's own, into a new drawing.
import { Download, ImagePlus, PenTool } from 'lucide-react'
import { useRef, useState } from 'react'
import { ago } from '../../../client/time'
import { Chip, Pill, StateWord } from '../../../design/controls'
import type { PlaygroundImage, PlaygroundSvg } from '../../../shared/types/playground'
import { loadPicture } from './editing/browser'
import type { PlaygroundApi } from './playgroundApi'
import { titleOf, versionInFocus, workInFocus, worksOf } from './thread'

type SvgModeProps = {
  readonly drawings: ReadonlyArray<PlaygroundSvg>
  readonly images: ReadonlyArray<PlaygroundImage>
  readonly chosenId: string | undefined
  readonly api: Pick<PlaygroundApi, 'draw'>
  readonly onStarted: () => Promise<void>
  readonly now: Date
  /** Reads a picture's bytes through the member's session; a test hands its own. */
  readonly load?: (url: string) => Promise<Blob>
}

const drawingWords = (drawing: PlaygroundSvg) =>
  drawing.status === 'failed' ? 'failed' : drawing.status === 'done' ? 'landed' : 'running'

const DrawingStage = ({ drawing, now }: { drawing: PlaygroundSvg | undefined; now: Date }) => {
  if (!drawing) {
    return (
      <div className="stage-art stage-empty">
        <h2 className="type-title" id="svg-title">
          Turn a picture into a drawing.
        </h2>
        <p className="quiet">The picture in focus is drawn as an SVG you can scale and edit.</p>
      </div>
    )
  }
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

export const SvgMode = ({
  drawings,
  images,
  chosenId,
  api,
  onStarted,
  now,
  load = loadPicture,
}: SvgModeProps) => {
  const [shownId, setShownId] = useState<string | undefined>()
  const [refusal, setRefusal] = useState<string | undefined>()
  const [busy, setBusy] = useState(false)
  const file = useRef<HTMLInputElement>(null)
  const work = workInFocus(worksOf(images), chosenId)
  const focus = work ? versionInFocus(work, chosenId) : undefined
  // A running or failed version is not drawn: the drawing starts from the last version that landed.
  const picture =
    focus?.status === 'done' && focus.picturePath
      ? focus
      : work?.versions.findLast((each) => each.status === 'done' && each.picturePath !== null)
  const shown = drawings.find((each) => each.id === shownId) ?? drawings[0]
  const draw = async (bytes: () => Promise<Blob>) => {
    setBusy(true)
    try {
      const result = await api.draw(await bytes())
      setRefusal(result.ok ? undefined : result.error.error)
      if (result.ok) {
        setShownId(result.value.svg.id)
        await onStarted()
      }
    } catch {
      setRefusal('The picture could not be read; try again, or start from a file.')
    } finally {
      setBusy(false)
    }
  }
  return (
    <div className="make">
      <div className="make-body">
        {drawings.length > 1 ? (
          <ol className="versions" aria-label="Drawings">
            {drawings.map((drawing, index) => (
              <li key={drawing.id}>
                <button
                  type="button"
                  className="version"
                  aria-label={`Drawing ${drawings.length - index}, ${drawingWords(drawing)}`}
                  aria-current={drawing.id === shown?.id ? 'true' : undefined}
                  onClick={() => setShownId(drawing.id)}
                >
                  {drawing.drawingPath ? (
                    <img src={drawing.drawingPath} alt="" loading="lazy" />
                  ) : (
                    <span className="version-mark">
                      <StateWord state={drawing.status === 'failed' ? 'failed' : 'running'} />
                    </span>
                  )}
                </button>
              </li>
            ))}
          </ol>
        ) : null}
        <section className="stage" aria-labelledby="svg-title">
          <DrawingStage drawing={shown} now={now} />
          {shown ? (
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
          ) : null}
        </section>
      </div>
      <div className="make-composer">
        <div className="composer">
          {refusal ? <output className="composer-refusal">{refusal}</output> : null}
          <div className="composer-bar">
            <Chip icon={ImagePlus} onClick={() => file.current?.click()} disabled={busy}>
              Picture
            </Chip>
            <input
              ref={file}
              type="file"
              accept="image/png,image/jpeg,image/webp"
              className="visually-hidden"
              tabIndex={-1}
              aria-label="Draw a picture of your own"
              onChange={(event) => {
                const picked = event.target.files?.[0]
                if (picked) void draw(async () => picked)
              }}
            />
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
                {work && picture ? `Draw “${titleOf(work)}”` : 'Draw the picture in focus'}
              </Pill>
            </span>
          </div>
        </div>
      </div>
    </div>
  )
}
