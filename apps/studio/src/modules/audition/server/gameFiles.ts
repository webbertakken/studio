// A game's files (docs/specs/010-audition/audition.md, Who may open a game): answered to nobody whose standing was not
// checked for this very request.
import { privateFiles } from '../../../server/storage/privateFiles'
import { AUDITION_FOLDER } from '../../../shared/audition/auditionApi'

export const GameFiles = privateFiles(AUDITION_FOLDER)
