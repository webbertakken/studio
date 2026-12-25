import type { OpenGame } from '../../../../shared/audition/auditionApi'
import type { CueSheet } from '../../../../shared/audition/cueSheet'
import { Script } from '../../../../shared/audition/scriptChoice'
import type { SoundShelf } from '../soundShelf'
import { createRoundEars } from './roundEars'
import type { Round } from './roundPlan'
import { createRoundPlayer, type RoundPlayer, type RoundWorld } from './roundPlayer'

/** Players for the rounds of a game, with what was chosen for it in them (docs/specs/010-audition/audition.md, The round). */

type Asked = {
  readonly game: OpenGame
  readonly sheet: CueSheet
  readonly rounds: readonly Round[]
  readonly shelf: SoundShelf
  readonly urlOf: (file: string) => string
  readonly loops?: boolean
  /** The sounds of a moment as they stand on the page; as the game was opened when they are not chosen there. */
  readonly poolAt?: RoundWorld['poolAt']
}

const nextFrame = (run: () => void) => {
  const frame = requestAnimationFrame(run)
  return () => cancelAnimationFrame(frame)
}

/** Every line of the game as it stands: written anew, said again or never said. */
const standingLines = ({ game, sheet }: Pick<Asked, 'game' | 'sheet'>) =>
  new Map(
    sheet.moments.map((moment) => [
      moment.id,
      Script.linesOf(moment, game.scripts[moment.id] ?? Script.none),
    ]),
  )

/** The songs that were put in at a place, in their order. */
export const songsChosenAt = (
  { songs, music }: Pick<OpenGame, 'songs' | 'music'>,
  place: string,
): OpenGame['songs'][string] =>
  (music[place]?.pool ?? []).flatMap((file) => songs[place]?.find((one) => one.file === file) ?? [])

export const createRoundPlayers = (asked: Asked): readonly RoundPlayer[] => {
  const { game, rounds, shelf, urlOf, loops = false } = asked
  const lines = standingLines(asked)
  return rounds
    .filter(({ film }) => game.files[film] !== undefined)
    .map((round) =>
      createRoundPlayer(round, {
        ears: createRoundEars(shelf),
        // A sheet names its files by their paths, a choice names its takes by their bytes.
        urlOf: (file) => urlOf(game.files[file] ?? file),
        poolAt: asked.poolAt ?? ((moment) => game.sounds[moment]?.pool ?? []),
        songsAt: (moment) => songsChosenAt(game, moment),
        lineAt: (moment, line) => lines.get(moment)?.find((one) => one.id === line) ?? null,
        frame: nextFrame,
        loops,
      }),
    )
}
