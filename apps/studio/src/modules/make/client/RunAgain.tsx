// Run again (information-architecture.md, States): a failed run is asked as it was. One of a team machine goes back in
// the queue; one of a provider is asked anew and says its price.
import { RotateCw } from 'lucide-react'
import type { ApiResult } from '../../../client/api'
import { useSettle } from '../../../client/useSettle'
import { Pill } from '../../../design/controls'
import type { PlaygroundImage } from '../../../shared/types/playground'
import type { PlaygroundApi } from './playgroundApi'
import { priceWords } from './Work'

export type Again = {
  readonly ask: () => Promise<ApiResult<unknown>>
  /** What asking costs; none for a run of a team machine, which is free. */
  readonly price?: string
}

export type RunAgainApi = Pick<PlaygroundApi, 'runAgain' | 'askAgain'>

/** How a failed picture is run again; not at all for a provider's edit, whose shape has to be drawn anew. */
export const againOfPicture = (
  { id, route, role, origin, modelId }: PlaygroundImage,
  api: RunAgainApi,
  now: Date,
): Again | undefined => {
  if (route === 'local') return { ask: () => api.runAgain(id) }
  if (route === null || role === null || origin === 'edit') return undefined
  return { ask: () => api.askAgain(id), price: priceWords(modelId, role, now.toISOString()) }
}

const NOT_FOUND = 404

const refusalWords = (result: ApiResult<unknown>): string | undefined => {
  if (result.ok) return undefined
  return result.status === NOT_FOUND ? 'This run is gone. Make it anew.' : result.error.error
}

/** The button that runs `again`, and why the studio refused it. */
export const useRunAgain = (again: Again | undefined, onChanged: () => Promise<void>) => {
  const { refusal, busy, settle } = useSettle(onChanged, refusalWords)
  return {
    refusal,
    button: again ? (
      <Pill
        icon={RotateCw}
        {...(again.price === undefined ? {} : { meta: again.price })}
        disabled={busy}
        onClick={() => void settle(again.ask)}
      >
        Run again
      </Pill>
    ) : null,
  }
}
