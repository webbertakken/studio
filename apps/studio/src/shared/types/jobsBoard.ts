/**
 * What `GET /jobs/board` answers (docs/specs/009-generation/generation-queue.md, The board): what each machine ran in
 * the last hour, and what comes next.
 */
import { Codec, type Decoder } from '../kernel'
import { JobProgress } from './jobProgress'
import type { GlobalJobView } from './worker'

/** How far back the board goes. */
export const BOARD_MS = 60 * 60_000
/** The waiting runs it names. */
export const BOARD_NEXT = 5

/** What a run is called on the board. */
export type BoardName = Pick<
  GlobalJobView,
  'id' | 'isPrivate' | 'gameId' | 'kind' | 'model' | 'prompt' | 'lent'
>

export type BoardRun = BoardName & {
  readonly machineId: string
  readonly state: 'running' | 'done' | 'failed'
  /** Null for a run that failed: the queue keeps only when that was. */
  readonly startedAt: string | null
  /** Null while it runs. */
  readonly endedAt: string | null
  readonly progress: JobProgress | null
  readonly lastError: string | null
}

export type JobsBoardView = {
  /** The studio's own clock, which every time here is of. */
  readonly now: string
  readonly runs: ReadonlyArray<BoardRun>
  /** The first that wait, the next one first. */
  readonly next: ReadonlyArray<BoardName>
  /** How many wait in all. */
  readonly waiting: number
}

const nullableText = Codec.nullable(Codec.string)

const nameFields = {
  id: Codec.string,
  isPrivate: Codec.boolean,
  gameId: Codec.string,
  kind: Codec.string,
  model: nullableText,
  prompt: nullableText,
  lent: Codec.nullable(Codec.object({ to: Codec.string, exitCode: Codec.nullable(Codec.number) })),
}

export const decodeJobsBoard: Decoder<JobsBoardView> = Codec.object({
  now: Codec.string,
  runs: Codec.array(
    Codec.object({
      ...nameFields,
      machineId: Codec.string,
      state: Codec.oneOf(['running', 'done', 'failed'] as const),
      startedAt: nullableText,
      endedAt: nullableText,
      progress: Codec.nullable(JobProgress.decode),
      lastError: nullableText,
    }),
  ),
  next: Codec.array(Codec.object(nameFields)),
  waiting: Codec.number,
})
