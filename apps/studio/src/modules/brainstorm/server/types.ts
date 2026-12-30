import type { StudioAuthContext, StudioAuthEnv } from '../../../server/auth'
import type { WordsWriter } from '../../words/server/askWords'
import type { BrainstormRepository } from './repository'

export type BrainstormApp = {
  Bindings: StudioAuthEnv
  Variables: StudioAuthContext['Variables'] & {
    brainstormRepository: BrainstormRepository
    /** Who writes the words, or null where nobody does. */
    wordsWriter: WordsWriter | null
    now: () => Date
    newId: () => string
    /** Work that outlives the answer (R2 deletes): the request's `waitUntil`. */
    background: (task: Promise<unknown>) => void
  }
}
