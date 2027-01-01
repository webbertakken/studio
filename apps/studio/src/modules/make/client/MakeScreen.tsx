// Make (information-architecture.md, Make): the mode bar over the mode shown, and a question above it while nothing is
// open. The loader reads the thread, the role defaults and the modes that can run, and what the shown mode lists.
import { useRouter } from '@tanstack/react-router'
import { type ReactNode, useCallback } from 'react'
import { useNow } from '../../../client/time'
import { REFRESH_INTERVAL_MS, useRefresh } from '../../../client/useRefresh'
import { telemetry } from '../../../shared/telemetry'
import { type MakeMode, MakeModes, type PlaygroundImage } from '../../../shared/types/playground'
import { loadModelRoles, setParameterDefault } from '../../generation/client/generationApi'
import { libraryApi } from '../../library/client/libraryApi'
import { audioApi, loadMusicModels, loadSongs, loadSounds } from './audioApi'
import { SoundMode } from './AudioModes'
import { loadMeshParameters } from './create3d/meshParameters'
import { CreateMode } from './CreateMode'
import { useCompositeLanded } from './editing/useCompositeLanded'
import { EditMode } from './EditMode'
import { Faces } from './faces'
import { Make } from './Make'
import { ModeBar } from './ModeBar'
import { MusicMode } from './MusicMode'
import { loadPictureParameters, type PictureParameters } from './pictureOptions'
import {
  loadDrawings,
  loadMeshes,
  loadMeshModels,
  loadModes,
  loadThread,
  playgroundApi,
} from './playgroundApi'
import { SvgMode } from './SvgMode'
import { isRunning, workInFocus, worksOf } from './thread'

/** How often an idle Make reads again; a running take reads every REFRESH_INTERVAL_MS. */
export const MAKE_IDLE_REFRESH_MS = 30_000

/** The words of the work `id` names, to start a picture like it; none when it is gone or has none. */
const wordsLike = async (id: string | undefined): Promise<string | undefined> => {
  if (id === undefined) return undefined
  const work = await libraryApi.item(id)
  return work.ok ? (work.value.prompt ?? undefined) : undefined
}

/** The small versions of the maker's newest pictures; without them a card shows the picture itself. */
const loadFaces = async (): Promise<Faces> => {
  const page = await libraryApi.page({ kind: 'picture' })
  if (page.ok) return Faces.of(page.value.items)
  telemetry.degraded(
    'client',
    'the small pictures could not be read; the cards show the large ones',
    {
      reason: page.error.error,
    },
  )
  return Faces.none
}

type MakeAsked = {
  readonly mode: string | undefined
  readonly like: string | undefined
  /** The picture in focus; nothing is without. */
  readonly chosenId: string | undefined
}

/** What Make shows for the asked mode: the mode shown and what it lists, and the words it starts with. */
export const loadMake = async ({ mode: asked, like, chosenId }: MakeAsked) => {
  const [images, defaults, modes, startWith] = await Promise.all([
    loadThread(chosenId),
    loadModelRoles().then((roles) => roles.defaults),
    loadModes(),
    wordsLike(like),
  ])
  const mode = MakeModes.shown(asked, modes)
  const pictures = mode === 'image' || mode === 'edit'
  const choosesPicture =
    mode === 'svg' || mode === '3d' || (mode === 'edit' && chosenId === undefined)
  const [drawings, meshes, meshModels, sounds, songs, musicModels, pictureParameters, faces] =
    await Promise.all([
      mode === 'svg' ? loadDrawings() : [],
      mode === '3d' ? loadMeshes() : [],
      mode === '3d' ? loadMeshModels() : [],
      mode === 'sound' ? loadSounds() : [],
      mode === 'music' ? loadSongs() : [],
      mode === 'music' ? loadMusicModels() : [],
      pictures ? loadPictureParameters(defaults) : {},
      choosesPicture ? loadFaces() : Faces.none,
    ])
  return {
    images,
    defaults,
    modes,
    mode,
    drawings,
    meshes,
    meshModels,
    meshParameters: await loadMeshParameters(meshModels),
    sounds,
    songs,
    musicModels,
    pictureParameters,
    faces,
    startWith,
  }
}

export type MakeData = Awaited<ReturnType<typeof loadMake>>

const busy = (data: MakeData): boolean =>
  isRunning(data.images) ||
  data.drawings.some((drawing) => drawing.status === 'pending') ||
  data.meshes.some((mesh) => mesh.status === 'pending') ||
  data.sounds.some((sound) => sound.status === 'pending' || sound.status === 'processing')

/** Whether something stands on the stage; without it the page starts something new. */
const isOpen = (
  { mode, images, drawings, meshes }: MakeData,
  chosenId: string | undefined,
  runId: string | undefined,
): boolean => {
  if (mode === 'svg') return drawings.some((drawing) => drawing.id === runId)
  if (mode === '3d') return meshes.some((mesh) => mesh.id === runId)
  if (mode === 'sound' || mode === 'music') return false
  return workInFocus(worksOf(images), chosenId) !== undefined
}

export const MakeScreen = ({
  data,
  chosenId,
  runId,
  onMode,
  onPick,
  onRun,
  onNew,
  start,
}: {
  data: MakeData
  /** The picture in focus. */
  chosenId: string | undefined
  /** The drawing or the 3D model on the stage. */
  runId: string | undefined
  onMode: (mode: MakeMode) => void
  onPick: (imageId: string) => void
  onRun: (runId: string) => void
  /** Leaves what is open, for something new in the same mode. */
  onNew: () => void
  /** What stands under the empty composer of Image: where the maker left off, and what needs them. */
  start: ReactNode
}) => {
  const router = useRouter()
  const now = useNow()
  const reload = useCallback(() => router.invalidate(), [router])
  useRefresh(busy(data) ? REFRESH_INTERVAL_MS : MAKE_IDLE_REFRESH_MS)
  useCompositeLanded(data.images, playgroundApi, reload)
  const started = async (image: PlaygroundImage) => {
    await reload()
    onPick(image.id)
  }
  const parameters: PictureParameters = {
    byModel: data.pictureParameters,
    setDefault: async (registryModelId, key, value, holder) => {
      const result = await setParameterDefault(registryModelId, key, value, holder)
      if (!result.ok) return result.error.error
      await reload()
      return null
    },
  }
  const shared = { images: data.images, chosenId, defaults: data.defaults, parameters, now }
  const fromPicture = { chosenId, runId, images: data.images, faces: data.faces, onPick, onRun }
  const open = isOpen(data, chosenId, runId)
  return (
    <div className="make-page" data-open={open || undefined}>
      {open ? null : <h2 className="make-question">What shall we make?</h2>}
      <ModeBar modes={data.modes} shown={data.mode} onPick={onMode} />
      {data.mode === 'edit' ? (
        <EditMode
          {...shared}
          faces={data.faces}
          api={playgroundApi}
          onPick={onPick}
          onStarted={started}
          onNew={onNew}
        />
      ) : data.mode === 'svg' ? (
        <SvgMode
          {...fromPicture}
          drawings={data.drawings}
          api={playgroundApi}
          onStarted={reload}
          onNew={onNew}
          now={now}
        />
      ) : data.mode === '3d' ? (
        <CreateMode
          runs={data.meshes}
          models={data.meshModels}
          parameters={{ byModel: data.meshParameters, setDefault: parameters.setDefault }}
          {...fromPicture}
          api={playgroundApi}
          onStarted={reload}
          onNew={onNew}
          now={now}
        />
      ) : data.mode === 'sound' ? (
        <SoundMode sounds={data.sounds} api={audioApi} onStarted={reload} now={now} />
      ) : data.mode === 'music' ? (
        <MusicMode
          songs={data.songs}
          models={data.musicModels}
          api={audioApi}
          onStarted={reload}
          now={now}
        />
      ) : (
        <Make
          {...shared}
          key={data.startWith}
          startWith={data.startWith}
          api={playgroundApi}
          onPick={onPick}
          onStarted={started}
          onNew={onNew}
        />
      )}
      {data.mode === 'image' && !open ? start : null}
    </div>
  )
}
