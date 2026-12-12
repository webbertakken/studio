import type { StudioAuthContext, StudioAuthEnv } from '../../../server/auth'
import type { BrainstormRepository } from './repository'
import type { WordsModel } from './wordsModel'

export type BrainstormApp = {
  Bindings: StudioAuthEnv
  Variables: StudioAuthContext['Variables'] & {
    brainstormRepository: BrainstormRepository
    /** The model that writes the words, or null when the Worker has no AI binding. */
    wordsModel: WordsModel | null
    now: () => Date
    newId: () => string
    /** Work that outlives the answer (R2 deletes): the request's `waitUntil`. */
    background: (task: Promise<unknown>) => void
  }
}
