/** A hearing in the queue (docs/specs/009-generation/audio-judges.md): which judge hears, what it is handed, and what it said. */
import { and, eq } from 'drizzle-orm'
import { createGraphicsDatabase, type GraphicsDatabase } from '../../../../server/db/graphicsClient'
import { type graphicsJobs, studioModels } from '../../../../server/db/graphicsSchema'
import { retryableD1 } from '../../../../server/db/withD1Retry'
import { describeDecodeFailure, Json, Result } from '../../../../shared/kernel'
import { telemetry } from '../../../../shared/telemetry'
import {
  AudioJudgeResult,
  type AudioJudgeTask,
  decodeAudioJudgeResult,
  decodeAudioJudgeTask,
  type JudgeSubject,
} from '../../../../shared/types/audioJudge'
import { judgeRoleOf } from '../../../../shared/types/judgeRoles'
import { enqueueGraphicsJob } from '../enqueue'
import type { OwnHolder } from '../modelParameterStore'
import { ModelRoleRepository } from '../roles/modelRoleRepository'
import { TakeAddress } from './takeAddress'

type HearingEnv = { STUDIO_DB: D1Database; WORKER_CONNECTIONS: DurableObjectNamespace }

/** What is to be heard: each take by the place it lies at in the studio's storage. */
export type HearingOrder = Omit<AudioJudgeTask, 'kind' | 'takes'> & {
  readonly id: string
  readonly project: string
  /** The registry's id of the judge. */
  readonly judge: string
  readonly takes: readonly { readonly id: string; readonly storageKey: string }[]
}

/** The judge chosen for `subject`, or null when none is chosen, or the chosen one is switched off. */
const judgeFor = async (binding: D1Database, subject: JudgeSubject): Promise<string | null> => {
  const chosen = (await new ModelRoleRepository(retryableD1(binding)).judges())[
    judgeRoleOf(subject)
  ]
  return chosen !== null && (await isJudge(createGraphicsDatabase(binding), chosen.modelId))
    ? chosen.modelId
    : null
}

/** Whether the registry holds `modelId` as a judge that may be asked. */
export const isJudge = async (database: GraphicsDatabase, modelId: string): Promise<boolean> => {
  const row = await database
    .select({ kind: studioModels.kind })
    .from(studioModels)
    .where(and(eq(studioModels.id, modelId), eq(studioModels.enabled, 1)))
    .get()
  return row?.kind === 'audio_judge'
}

const queue = async (
  env: HearingEnv,
  origin: string,
  { id, project, judge, takes, ...asked }: HearingOrder,
  own: OwnHolder,
): Promise<void> => {
  const task: AudioJudgeTask = {
    kind: 'audio_judge',
    ...asked,
    takes: takes.map((take) => ({
      id: take.id,
      url: TakeAddress.place(origin, id, take.storageKey),
    })),
  }
  const checked = decodeAudioJudgeTask(task)
  if (!checked.ok) throw new Error(`no hearing: ${describeDecodeFailure(checked.violation)}`)
  await enqueueGraphicsJob(
    env,
    { jobId: id, gameId: project, model: judge, prompt: asked.brief, task },
    own,
  )
  telemetry.trace('listening', 'a hearing was queued', {
    jobId: id,
    judge,
    subject: asked.subject,
    takes: takes.length,
    questions: asked.questions.length,
  })
}

/** What the judge said of every take of its task, or why its answer is no use. */
const answerOf = (
  row: Pick<typeof graphicsJobs.$inferSelect, 'id' | 'task' | 'resultJson'>,
): Result<{ readonly task: AudioJudgeTask; readonly result: AudioJudgeResult }, string> => {
  const [task, result] = [Json.parse(row.task ?? ''), Json.parse(row.resultJson ?? '')]
  const asked = task.ok ? decodeAudioJudgeTask(task.value) : null
  if (!asked?.ok) return Result.fail('its task does not read')
  const said = result.ok ? decodeAudioJudgeResult(result.value) : null
  if (said?.ok)
    return Result.ok({ task: asked.value, result: AudioJudgeResult.of(asked.value, said.value) })
  const why = said === null ? 'no JSON' : describeDecodeFailure(said.violation)
  telemetry.degraded('listening', 'a judge answered what does not read', { jobId: row.id, why })
  return Result.fail(`the judge's answer does not read: ${why}`)
}

export const Hearings = { judgeFor, queue, answerOf } as const
