// Make (information-architecture.md, Make): the mode bar over the mode shown. The loader reads the
// thread, the role defaults and the modes that can run, and what the shown mode lists.
import { useRouter } from '@tanstack/react-router'
import { useCallback } from 'react'
import { useNow } from '../../../client/time'
import { REFRESH_INTERVAL_MS, useRefresh } from '../../../client/useRefresh'
import { type MakeMode, MakeModes, type PlaygroundImage } from '../../../shared/types/playground'
import { loadModelRoles } from '../../generation/client/generationApi'
import { audioApi, loadMusicModels, loadSongs, loadSounds } from './audioApi'
import { SoundMode } from './AudioModes'
import { useCompositeLanded } from './editing/useCompositeLanded'
import { EditMode } from './EditMode'
import { Make } from './Make'
import { ModeBar } from './ModeBar'
import { MusicMode } from './MusicMode'
import { loadDrawings, loadModes, loadThread, playgroundApi } from './playgroundApi'
import { SvgMode } from './SvgMode'
import { isRunning } from './thread'

/** How often an idle Make reads again; a running take reads every REFRESH_INTERVAL_MS. */
export const MAKE_IDLE_REFRESH_MS = 30_000

/** What Make shows for the asked mode: the mode shown and what it lists. */
export const loadMake = async (asked: string | undefined) => {
  const [images, defaults, modes] = await Promise.all([
    loadThread(),
    loadModelRoles().then((roles) => roles.defaults),
    loadModes(),
  ])
  const mode = MakeModes.shown(asked, modes)
  const [drawings, sounds, songs, musicModels] = await Promise.all([
    mode === 'svg' ? loadDrawings() : [],
    mode === 'sound' ? loadSounds() : [],
    mode === 'music' ? loadSongs() : [],
    mode === 'music' ? loadMusicModels() : [],
  ])
  return { images, defaults, modes, mode, drawings, sounds, songs, musicModels }
}

export type MakeData = Awaited<ReturnType<typeof loadMake>>

const busy = (data: MakeData): boolean =>
  isRunning(data.images) ||
  data.drawings.some((drawing) => drawing.status === 'pending') ||
  data.sounds.some((sound) => sound.status === 'pending' || sound.status === 'processing')

export const MakeScreen = ({
  data,
  chosenId,
  onMode,
  onPick,
}: {
  data: MakeData
  chosenId: string | undefined
  onMode: (mode: MakeMode) => void
  onPick: (imageId: string) => void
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
  const shared = { images: data.images, chosenId, defaults: data.defaults, now }
  return (
    <>
      <ModeBar modes={data.modes} shown={data.mode} onPick={onMode} />
      {data.mode === 'edit' ? (
        <EditMode {...shared} api={playgroundApi} onPick={onPick} onStarted={started} />
      ) : data.mode === 'svg' ? (
        <SvgMode
          drawings={data.drawings}
          images={data.images}
          chosenId={chosenId}
          api={playgroundApi}
          onStarted={reload}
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
        <Make {...shared} api={playgroundApi} onPick={onPick} onStarted={started} />
      )}
    </>
  )
}
