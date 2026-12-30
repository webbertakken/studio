/**
 * A song's title and covers (information-architecture.md, Make: Music): the maker's title, or three words that Claude
 * names the song with; and for each take a cover drawn by the default picture model (the `generate` role, local or
 * hosted), of a scene of its own that the same answer describes. Neither may hold a song back: when no words come in time
 * the description names it and makes the prompts; a cover that does not start is noted.
 */
import { messageOf, type PlayerUid, Result } from '../../../../shared/kernel'
import { answerExcerpt, SongWords, type SongNaming } from '../../../../shared/music/songWords'
import { telemetry } from '../../../../shared/telemetry'
import { JobSeed } from '../../../../shared/types/jobSeed'
import { runRole, type RunRoleDependencies } from '../../../generation/server/roles/runRole'
import { AskWords, type WordsDependencies } from '../../../words/server/askWords'

/** How long a new song waits for its words, in all: its maker waits with it. Safe range 8..=30 s. */
export const SONG_WORDS_WAIT_MS = 20_000

export type SongArtDependencies = {
  readonly words: WordsDependencies
  readonly roles: RunRoleDependencies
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

/** Room for the title and its JSON, and for each cover's prompt, in characters. */
const WORDS_CHARACTERS = { title: 600, cover: 1_200 } as const

const wordsQuestion = (song: SongNaming, takes: number) => ({
  call: 'song name',
  about: song.title ?? song.caption.trim().slice(0, 120),
  messages: SongWords.messages(song, takes),
  maxCharacters: WORDS_CHARACTERS.title + WORDS_CHARACTERS.cover * takes,
  waitMs: SONG_WORDS_WAIT_MS,
  read: (answer: string) => {
    const read = SongWords.read(answer, takes, song.title)
    return read === null
      ? Result.fail({ message: `the answer did not read: ${answerExcerpt(answer)}` })
      : Result.ok(read)
  },
  fixed: () => ({
    title: song.title ?? SongWords.fallbackTitle(song.caption),
    imagePrompts: SongWords.fallbackPrompts(song.caption, takes),
  }),
})

/** The title and a prompt for each of `takes` covers: Claude's, else the description's. */
export async function songWordsFor(
  words: WordsDependencies,
  uid: PlayerUid,
  song: SongNaming,
  takes: number,
): Promise<SongWording> {
  const fallback = (why: string) => {
    const title = song.title ?? SongWords.fallbackTitle(song.caption)
    telemetry.degraded('music', 'a song was named by its description', { why })
    return { title, coverPrompts: SongWords.fallbackPrompts(song.caption, takes) }
  }
  try {
    const written = await AskWords.ask(words, uid, wordsQuestion(song, takes))
    return written.ok
      ? { title: written.value.title, coverPrompts: written.value.imagePrompts }
      : fallback(written.violation.message)
  } catch (error) {
    return fallback(messageOf(error))
  }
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
  uid: PlayerUid,
  song: SongNaming & {
    readonly project: string
    readonly coverRunId: string
    readonly requestedBy: string
    readonly take?: number | null
  },
): Promise<SongArt> {
  const { title, coverPrompts } = await songWordsFor(dependencies.words, uid, song, 1)
  const coverPrompt = SongWords.forTake(coverPrompts[0] ?? '', song.take ?? 1)
  const cover = await startCover(dependencies.roles, {
    project: song.project,
    runId: song.coverRunId,
    requestedBy: song.requestedBy,
    prompt: coverPrompt,
  })
  return { title, coverPrompt, cover }
}
