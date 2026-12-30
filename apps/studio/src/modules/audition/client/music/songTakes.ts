import type { Song } from '../../../../shared/audition/auditionApi'
import type { WholeCasting } from '../../../../shared/casting/castingApi'
import { MUSIC_MODEL_ID } from '../../../../shared/types/music'
import { type LeftTake, LeftOut } from '../casting/leftOut'

/** The songs that a casting made, as the page of its game keeps a song. */

/** Of a song that no machine measured: drawn flat, as loud as the song model makes every song (castings.md, Music). */
const UNMEASURED = {
  level: -16,
  about: null,
  shape: Array.from({ length: 200 }, () => 50),
} as const

/** Every song of a casting that can be heard, with those that it left out. */
const songsOf = (casting: WholeCasting): readonly Song[] => {
  const left = new Map(
    LeftOut.passesOf(casting)
      .flatMap(({ ideas }) => ideas.flatMap(({ takes }) => takes))
      .map((take): [string, Pick<LeftTake, 'name' | 'prompt'>] => [take.file, take]),
  )
  const listed = new Map(casting.shortlist.map((one) => [one.file, one]))
  return casting.takes.flatMap(({ file, seconds, song }): Song[] => {
    const said = file === null ? undefined : (listed.get(file) ?? left.get(file))
    if (file === null || seconds === null || said === undefined) return []
    return [
      {
        file,
        title: said.name,
        prompt: said.prompt,
        model: MUSIC_MODEL_ID,
        seed: null,
        seconds,
        level: song?.level ?? UNMEASURED.level,
        about: song?.about ?? UNMEASURED.about,
        shape: [...(song?.shape ?? UNMEASURED.shape)],
      },
    ]
  })
}

export const SongTakes = { songsOf } as const
