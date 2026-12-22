/**
 * A song's title and covers (information-architecture.md, Make: Music): the maker's title, or three words a language
 * model (Workers AI, as Brainstorming's words) names the song with; and for each take a cover drawn by the default
 * picture model (the `generate` role, local or hosted), of a scene of its own that the same call writes. Neither may
 * hold a song back: without a model, or past its time, the description names it and makes the prompts; a cover that does
 * not start is noted.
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

/** A song's title, and what the cover of each take shows. */
export type SongWording = { readonly title: string; readonly coverPrompts: ReadonlyArray<string> }

/** A cover's run, or why it did not start. */
export type SongCover =
  | { readonly runId: string; readonly route: 'local' | 'hosted' }
  | { readonly error: string }

export type SongArt = {
  readonly title: string
  readonly coverPrompt: string
  readonly cover: SongCover
}

/** Room for the title and its JSON, and for each cover's prompt, in tokens. */
const WORDS_TOKENS = { title: 200, cover: 200 } as const

const withinTime = <T>(work: Promise<T>, ms: number): Promise<T> =>
  Promise.race([
    work,
    new Promise<T>((_, reject) => {
      setTimeout(() => reject(new Error(`no answer within ${ms} ms`)), ms)
    }),
  ])

/** The title and a prompt for each of `takes` covers: the first model whose answer reads, else the description's. */
export async function songWordsFor(
  dependencies: Pick<SongArtDependencies, 'words' | 'timeoutMs'>,
  song: SongNaming,
  takes: number,
): Promise<SongWording> {
  const fallback = (why: string) => {
    const title = song.title ?? SongWords.fallbackTitle(song.caption)
    telemetry.degraded('music', 'a song was named by its description', { why })
    return { title, coverPrompts: SongWords.fallbackPrompts(song.caption, takes) }
  }
  const model = dependencies.words
  if (model === null) return fallback('no words model')
  const misses: string[] = []
  for (const id of SONG_WORDS_MODELS) {
    try {
      const answer = await withinTime(
        model.run(id, {
          messages: SongWords.messages(song, takes),
          max_tokens: WORDS_TOKENS.title + WORDS_TOKENS.cover * takes,
          temperature: 0.8,
        }),
        dependencies.timeoutMs ?? SONG_WORDS_TIMEOUT_MS,
      )
      const read = SongWords.read(answer, takes)
      if (read !== null) {
        if (misses.length > 0)
          telemetry.degraded('music', 'a song\u2019s words came from a later model', {
            model: id,
            misses,
          })
        return { title: song.title ?? read.title, coverPrompts: read.imagePrompts }
      }
      misses.push(`${id}: the answer did not read: ${answerExcerpt(answer)}`)
    } catch (error) {
      misses.push(`${id}: ${messageOf(error)}`)
    }
  }
  return fallback(misses.join('; '))
}

type CoverRun = {
  readonly project: string
  readonly runId: string
  readonly requestedBy: string
  readonly prompt: string
}

/** Starts a cover with the project's default picture model; what keeps it from starting is answered, never thrown. */
export async function startCover(roles: RunRoleDependencies, cover: CoverRun): Promise<SongCover> {
  const refused = (reason: string, message: string): SongCover => {
    telemetry.degraded('music', 'a song\u2019s cover did not start', {
      runId: cover.runId,
      reason,
      message,
    })
    return { error: message }
  }
  try {
    const run = await runRole(roles, {
      role: 'generate',
      gameId: cover.project,
      modelId: null,
      runId: cover.runId,
      requestedBy: cover.requestedBy,
      prompt: cover.prompt,
      seed: JobSeed.fresh(),
    })
    if (!run.ok) return refused(run.reason, run.message)
    telemetry.trace('music', 'a song\u2019s cover started', {
      runId: cover.runId,
      route: run.run.route,
      model: run.run.plan.modelId,
    })
    return { runId: cover.runId, route: run.run.route }
  } catch (error) {
    return refused('thrown', messageOf(error))
  }
}

/** Name one song (unless it has a title) and start its cover; `take` when it is one of several. */
export async function songArtFor(
  dependencies: SongArtDependencies,
  song: SongNaming & {
    readonly project: string
    readonly coverRunId: string
    readonly requestedBy: string
    readonly take?: number | null
  },
): Promise<SongArt> {
  const { title, coverPrompts } = await songWordsFor(dependencies, song, 1)
  const coverPrompt = SongWords.forTake(coverPrompts[0] ?? '', song.take ?? 1)
  const cover = await startCover(dependencies.roles, {
    project: song.project,
    runId: song.coverRunId,
    requestedBy: song.requestedBy,
    prompt: coverPrompt,
  })
  return { title, coverPrompt, cover }
}
