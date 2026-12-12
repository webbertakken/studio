import { unreachable } from '../../../../shared/kernel'
import type { Context } from 'hono'
import { findGame } from '../../../../shared'
import type { GraphicsJob, QueueJobView } from '../../../../shared'
import { loadJobState } from '../jobStateDatabase'
import { jobStatusOf } from '../jobStatus'

/**
 * Fire-and-forget DO RPC.  Uses `executionCtx.waitUntil` in production
 * so the response doesn't block on the round-trip; in tests where the
 * ctx isn't present, falls back to awaiting (still cheap).
 */
export function defer<T>(c: Context, promise: Promise<T>): void {
  try {
    c.executionCtx.waitUntil(promise)
  } catch {
    // No execution context (e.g. vitest) — await on the next tick so
    // we don't dangle.
    void promise
  }
}

/** Lazy hydration cache, keyed by gameId — same pattern as the previous module. */
const jobStores = new Map<string, Map<string, GraphicsJob>>()

export function invalidateJobStore(gameId: string): void {
  jobStores.delete(gameId)
}

export async function getJobStore(
  gameId: string,
  database: import('../../../../server/db/graphicsClient').GraphicsDatabase,
): Promise<Map<string, GraphicsJob>> {
  let store = jobStores.get(gameId)
  if (store) return store

  const game = findGame(gameId)
  if (!game?.assets.graphics) return new Map()

  store = new Map<string, GraphicsJob>()
  const jobs = game.assets.graphics.generateJobs()
  const persisted = await loadJobState(database, gameId)

  for (const job of jobs) {
    const saved = persisted.get(job.id)
    if (saved) {
      store.set(job.id, {
        ...job,
        status: jobStatusOf(saved.status),
        generatedAt: saved.generatedAt ?? undefined,
        model: saved.model ?? job.defaultModel,
        vramGbEstimate: saved.vramGbEstimate || job.vramGbEstimate,
        attempts: saved.attempts,
        lastError: saved.lastError ?? undefined,
        prompt: saved.prompt ?? undefined,
        generationMeta: saved.generationMeta ?? undefined,
        claimedBy: saved.claimedBy ?? undefined,
        claimedAt: saved.claimedAt ?? undefined,
        startedAt: saved.startedAt ?? undefined,
        completedAt: saved.completedAt ?? undefined,
      })
    } else {
      store.set(job.id, { ...job, model: job.defaultModel })
    }
  }

  jobStores.set(gameId, store)
  return store
}

export function extractPromptFromTask(
  task: import('../../../../shared').WorkerTaskPayload,
): string {
  switch (task.kind) {
    case 'image':
      return task.prompt
    case 'llm':
      return task.messages[task.messages.length - 1]?.content ?? ''
    case 'audio_stt':
      return task.inputUrl
    case 'audio_tts':
      return task.text
    case 'video':
      return task.prompt
    // A picture-to-3D or picture-to-SVG job has no words; its picture URL is a capability, never a prompt.
    case 'mesh':
    case 'svg':
      return ''
    // A conversion's "prompt" is what it converts: the pinned source and its file.
    case 'model_convert':
      return `${task.source} ${task.file}`
    case 'sound':
      return task.prompt
    default:
      return unreachable(task)
  }
}

export function toView(job: GraphicsJob): QueueJobView {
  return {
    id: job.id,
    gameId: 'game-of-elements', // single-game for now; widen when needed
    assetName: job.assetName,
    ext: job.ext,
    name: job.name,
    categories: job.categories,
    model: job.model ?? job.defaultModel,
    vramGbEstimate: job.vramGbEstimate,
    status: job.status,
    attempts: job.attempts,
    claimedBy: job.claimedBy ?? null,
    claimedAt: job.claimedAt ?? null,
    startedAt: job.startedAt ?? null,
    completedAt: job.completedAt ?? null,
    lastError: job.lastError ?? null,
    prompt: job.prompt ?? null,
    generatedAt: job.generatedAt ?? null,
  }
}

// ---------------------------------------------------------------------------
// Human-facing queue routes
// ---------------------------------------------------------------------------
