import { CastingFacts } from '../casting/castingFacts'
import { TheTen } from '../casting/theTen'
import type { SongDesks } from './useSongDesks'

/** What stands at the place on the screen, read from the desk of its songs and that of its castings. */

type Read = Pick<SongDesks, 'desk' | 'casting' | 'order'>

export type SongFacts = ReturnType<typeof factsOf>

export const factsOf = ({ desk, casting, order }: Read) => {
  const { place } = desk.get()
  const at = CastingFacts.momentOf(casting, place)
  const song = desk.inHand()
  const { line, earlier } = at
  const [first] = order.filesAt(place)
  const listing = [...(line === null ? [] : [line]), ...earlier]
  return {
    ...CastingFacts.gameOf({
      casting,
      moments: desk.places,
      isSettled: (id) => desk.choiceAt(id).settled,
      hasAny: (id) => desk.songsAt(id).length > 0,
    }),
    ...at,
    place,
    song,
    sourceName: song?.title ?? null,
    groups: desk.groups(),
    /** How many songs that wait for a choice were turned down; those of the castings before the newest are over. */
    turnedDown: (line === null || line.shortlist.length === 0
      ? desk.songsAt(place).map(({ file }) => file)
      : [...line.shortlist.map(({ file }) => file), ...at.back]
    ).filter((file) => casting.refusalOf(place, file) !== null).length,
    /** The song that stands first by a judge's order, and what was said of it; null when nobody judged them. */
    first:
      first === undefined || at.heardOf(first) === null
        ? null
        : { song: desk.songOf(first) ?? null, said: at.heardOf(first) },
    /** Which place a song has in the order of the casting that found it; null for one that no judge heard. */
    turnOf: (file: string): { readonly place: number; readonly of: number } | null => {
      const list = listing.find(({ shortlist }) => shortlist.some((one) => one.file === file))
      const turn = list === undefined ? null : TheTen.placeOf(list.shortlist, file)
      return list === undefined || turn === null ? null : { place: turn, of: list.shortlist.length }
    },
    /** How many songs wait for a press, as one is in hand; null when what stands there is what the judge says now. */
    waiting: order.get().waiting[place] ?? null,
  }
}
