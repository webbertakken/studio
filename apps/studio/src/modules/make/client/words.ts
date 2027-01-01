// What a maker has typed in Make and not yet run (information-architecture.md, Make), one place for each kind of work.
import { keptValue } from '../../../design/kept'
import { SOUND_SECONDS } from './audioApi'
import { SongDraft } from './songDraft'
import type { TypedParameters } from './typedParameters'

export const pictureWords = keptValue('')
export const editWords = keptValue('')
/** The options typed for each picture model, by its registry id. */
export const pictureSettings = keptValue<Readonly<Record<string, TypedParameters>>>({})
export const soundWords = keptValue('')
export const soundSeconds = keptValue(String(SOUND_SECONDS.default))
export const songDraft = keptValue(SongDraft.empty())
export const sunoWords = keptValue('')
/** The settings typed for each 3D model, by its id. */
export const meshSettings = keptValue<Readonly<Record<string, TypedParameters>>>({})
/** The 3D model that was picked; none leaves it to the studio. */
export const meshModelId = keptValue<string | undefined>(undefined)
