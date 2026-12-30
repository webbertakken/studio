import { moduleApi } from '../../../../shared/apiPaths'
/**
 * Where a judge's worker brings a take in from (docs/specs/009-generation/generation-queue.md, Run inputs): an address
 * with a key nobody can work out, told to the worker alone and good while its job is in flight. The take stays where
 * it lies: the job's own task says which file its address opens, so nothing is copied.
 */
import { Json } from '../../../../shared/kernel'
import { decodeAudioJudgeTask } from '../../../../shared/types/audioJudge'

const BASE = `${moduleApi('generation')}/run-input`

export const TakeAddress = {
  place: (origin: string, jobId: string, storageKey: string): string =>
    `${origin.replace(/\/+$/, '')}${BASE}/${jobId}/${crypto.randomUUID().replaceAll('-', '')}/${storageKey}`,

  /** The file `asked` opens for the job whose task is `task`, or null when that task names no such address. */
  storageKey: (
    task: string | null,
    jobId: string,
    asked: { readonly key: string; readonly storageKey: string },
  ): string | null => {
    const parsed = Json.parse(task ?? '')
    const hearing = parsed.ok ? decodeAudioJudgeTask(parsed.value) : parsed
    if (!hearing.ok) return null
    const address = `${BASE}/${jobId}/${asked.key}/${asked.storageKey}`
    return hearing.value.takes.some(({ url }) => new URL(url).pathname === address)
      ? asked.storageKey
      : null
  },
} as const
