/**
 * A song's title and cover (information-architecture.md, Make: Music): the maker's title, or three words a language
 * model (Workers AI, as Brainstorming's words) names the song with; and a cover drawn by the default picture model
 * (the `generate` role, local or hosted) from a prompt the same call writes. Neither may hold a song back: without a
 * model, or past its time, the description names it and makes the prompt; a cover that does not start is noted.
 */
import { messageOf } from '../../../../shared/kernel'
import {
  answerExcerpt,
  SONG_WORDS_MODELS,
  SongWords,
  type SongNaming,
} from '../../../../shared/music/songWords'
import { telemetry } from '../../../../shared/telemetry'
import { JobSeed } from '../../../../shared/types/jobSeed'
import type { WordsModel } from '../../../brainstorm/server/wordsModel'
import { runRole, type RunRoleDependencies } from '../../../generation/server/roles/runRole'

/** How long each model may take before the next is asked. Safe range 3..=20 s. */
export const SONG_WORDS_TIMEOUT_MS = 8_000

export type SongArtDependencies = {
  /** Workers AI; null where the studio has none (development, tests). */
  readonly words: WordsModel | null
  readonly roles: RunRoleDependencies
  readonly timeoutMs?: number
}

export type SongArt = {
  readonly title: string
  readonly coverPrompt: string
  /** The cover's run, or why it did not start. */
  readonly cover:
    | { readonly runId: string; readonly route: 'local' | 'hosted' }
    | { readonly error: string }
}

const withinTime = <T>(work: Promise<T>, ms: number): Promise<T> =>
  Promise.race([
    work,
    new Promise<T>((_, reject) => {
      setTimeout(() => reject(new Error(`no answer within ${ms} ms`)), ms)
    }),
  ])

/** The title and the cover prompt: the first model whose answer reads, else the description's. */
async function wordsFor(
  dependencies: SongArtDependencies,
  song: SongNaming,
): Promise<{ readonly title: string; readonly coverPrompt: string }> {
  const fallback = (why: string) => {
    const title = song.title ?? SongWords.fallbackTitle(song.caption)
    telemetry.degraded('music', 'a song was named by its description', { why })
    return { title, coverPrompt: SongWords.fallbackPrompt(song.caption) }
  }
  const model = dependencies.words
  if (model === null) return fallback('no words model')
  const misses: string[] = []
  for (const id of SONG_WORDS_MODELS) {
    try {
      const answer = await withinTime(
        model.run(id, { messages: SongWords.messages(song), max_tokens: 400, temperature: 0.8 }),
        dependencies.timeoutMs ?? SONG_WORDS_TIMEOUT_MS,
      )
      const read = SongWords.read(answer)
      if (read !== null) {
        if (misses.length > 0)
          telemetry.degraded('music', 'a song\u2019s words came from a later model', {
            model: id,
            misses,
          })
        return { title: song.title ?? read.title, coverPrompt: read.imagePrompt }
      }
      misses.push(`${id}: the answer did not read: ${answerExcerpt(answer)}`)
    } catch (error) {
      misses.push(`${id}: ${messageOf(error)}`)
    }
  }
  return fallback(misses.join('; '))
}

/** Name the song (unless it has a title) and start its cover with the project's default picture model. */
export async function songArtFor(
  dependencies: SongArtDependencies,
  song: SongNaming & {
    readonly project: string
    readonly coverRunId: string
    readonly requestedBy: string
  },
): Promise<SongArt> {
  const { title, coverPrompt } = await wordsFor(dependencies, song)
  const run = await runRole(dependencies.roles, {
    role: 'generate',
    gameId: song.project,
    modelId: null,
    runId: song.coverRunId,
    requestedBy: song.requestedBy,
    prompt: coverPrompt,
    seed: JobSeed.fresh(),
  })
  if (!run.ok) {
    telemetry.degraded('music', 'a song\u2019s cover did not start', {
      runId: song.coverRunId,
      reason: run.reason,
      message: run.message,
    })
    return { title, coverPrompt, cover: { error: run.message } }
  }
  telemetry.trace('music', 'a song was named and its cover started', {
    runId: song.coverRunId,
    route: run.run.route,
    model: run.run.plan.modelId,
    titled: song.title !== null,
  })
  return { title, coverPrompt, cover: { runId: song.coverRunId, route: run.run.route } }
}
