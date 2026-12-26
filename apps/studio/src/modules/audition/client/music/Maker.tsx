import type { Song } from '../../../../shared/audition/auditionApi'
import { ACE_MUSIC_ATTRIBUTION, MUSIC_MODEL_ID } from '../../../../shared/types/music'

/** Who made a song. ACE Music's licence asks for its name, linked, wherever its music plays. */
export const Maker = ({ model }: Pick<Song, 'model'>) =>
  model === MUSIC_MODEL_ID ? (
    <a className="song-maker" href={ACE_MUSIC_ATTRIBUTION.url} target="_blank" rel="noreferrer">
      {ACE_MUSIC_ATTRIBUTION.name}
    </a>
  ) : (
    <span>{model}</span>
  )
