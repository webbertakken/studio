// The details of the open asset (information-architecture.md, Library): the asset itself (a picture, a 3D model in the
// viewer, a song or a sound to play), its facts and what can be done with it.
import { Download } from 'lucide-react'
import { type ComponentType, lazy, type ReactNode, Suspense } from 'react'
import { ago } from '../../../client/time'
import { AudioPlayer } from '../../../design/audio/AudioPlayer'
import type { LibraryItem } from '../../../shared/library'
import { projectName } from '../../../shared/projectNames'
import type { MeshViewerProps } from '../../make/client/viewer/MeshViewer'
import { SendToReview } from '../../review/client/SendToReview'
import { isHeard, madeByOf, titleOf, wordsOf } from './assets'
import { DrawSongPictureButton, type DrawSongPicture } from './DrawSongPicture'
import type { DrawModel } from './keepPoster'

export type AssetViewer = ComponentType<MeshViewerProps>

const LazyViewer = lazy(() => import('../../make/client/viewer/MeshViewer'))

const loadModel = async (path: string): Promise<ArrayBuffer> => {
  const response = await fetch(path, { credentials: 'same-origin' })
  if (!response.ok) throw new Error(`the model could not be read (${response.status})`)
  return response.arrayBuffer()
}

const Shown = ({
  item,
  Viewer,
  onDrawn,
}: {
  item: LibraryItem
  Viewer: AssetViewer
  onDrawn: ((draw: DrawModel) => void) | undefined
}) => {
  if (item.kind === 'model')
    return (
      <Suspense fallback={<p className="library-panel-art quiet">Loading the viewer</p>}>
        <Viewer
          modelPath={item.file}
          loadModel={loadModel}
          label={item.maker ? `3D model by ${item.maker.name}` : '3D model'}
          onShown={item.wantsPoster ? onDrawn : undefined}
        />
      </Suspense>
    )
  if (isHeard(item))
    return (
      <>
        {item.face ? <img className="library-panel-art" src={item.face} alt="" /> : null}
        <AudioPlayer key={item.id} src={item.file} title={titleOf(item)} />
      </>
    )
  return <img className="library-panel-art" src={item.file} alt={item.prompt ?? ''} />
}

const SONG = 'song.'

/** The id of the song `item` is, when it has no picture to show; null otherwise. */
const bareSongIdOf = (item: LibraryItem): string | null =>
  item.face === null && item.id.startsWith(SONG) ? item.id.slice(SONG.length) : null

const Fact = ({ term, value }: { term: string; value: string | null | undefined }) =>
  value ? (
    <>
      <dt>{term}</dt>
      <dd>{value}</dd>
    </>
  ) : null

export const AssetDetails = ({
  item,
  titleId,
  me,
  machineName,
  now,
  strip,
  actions,
  drawSongPicture,
  onDrawn,
  Viewer = LazyViewer,
}: {
  item: LibraryItem
  /** The id of its title, which names what holds the details. */
  titleId: string
  /** The reader’s id: their own work reads “You”. */
  me?: string
  machineName: string | undefined
  now: Date
  /** The works made together with it, under the asset. */
  strip?: ReactNode
  /** What comes before Send to review and Download. */
  actions?: ReactNode
  /** Asks for the picture of a song that has none; a test hands its own. */
  drawSongPicture?: DrawSongPicture | undefined
  /** The viewer shows a 3D model nobody has drawn yet: `draw` draws it. */
  onDrawn?: (draw: DrawModel) => void
  Viewer?: AssetViewer | undefined
}) => (
  <>
    <Shown item={item} Viewer={Viewer} onDrawn={onDrawn} />
    {strip}
    <h2 className="type-title" id={titleId}>
      {titleOf(item)}
    </h2>
    <span className="row-actions">
      {actions}
      {bareSongIdOf(item) !== null ? (
        <DrawSongPictureButton
          key={`picture of ${item.id}`}
          songId={bareSongIdOf(item) ?? ''}
          draw={drawSongPicture}
        />
      ) : null}
      <SendToReview key={item.id} asset={item.asset} title={wordsOf(item)} model={item.model} />
      <a className="pill" data-variant="secondary" href={item.file} download>
        <Download className="pill-icon" aria-hidden="true" />
        <span>Download</span>
      </a>
    </span>
    <dl className="facts">
      <Fact term="Made by" value={item.maker ? madeByOf(item, me) : null} />
      <Fact term="Made" value={ago(item.madeAt, now)} />
      <Fact term="Model" value={item.model} />
      <Fact term="Machine" value={machineName} />
      <Fact term="Project" value={projectName(item.project)} />
      <Fact term="Prompt" value={item.prompt === titleOf(item) ? null : item.prompt} />
    </dl>
  </>
)
