// A project's name as people read it: the studio's own projects by their words, any other by its id.
import { LENT_PROJECT } from './types/lentRun'
import { PLAYGROUND_PROJECT_ID } from './types/playground'

const ownNames: Readonly<Record<string, string>> = {
  [PLAYGROUND_PROJECT_ID]: 'Playground',
  adhoc: 'Ad hoc',
  [LENT_PROJECT]: 'Lent runs',
}

export const projectName = (projectId: string): string => ownNames[projectId] ?? projectId
