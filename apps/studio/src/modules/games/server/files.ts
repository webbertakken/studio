import { privateFiles } from '../../../server/storage/privateFiles'
import { GAMES_FOLDER } from '../../../shared/games/gamesApi'

/** The pictures and sounds that a game tells its items with, in a folder of the game. */
export const ItemFiles = privateFiles(GAMES_FOLDER)
