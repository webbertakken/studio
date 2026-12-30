/**
 * Pure helpers used by the `WorkerConnections` Durable Object to match
 * queued jobs to connected workers (and vice-versa), then atomically
 * commit the claim against D1.
 *
 * The DO is the only authoritative caller; the helpers stay pure so
 * they can be exercised without the wrangler runtime.
 */
import {
  and,
  asc,
  eq,
  gte,
  inArray,
  isNull,
  lt,
  lte,
  notInArray,
  or,
  sql,
  type SQL,
} from 'drizzle-orm'
import type { SQLiteColumn } from 'drizzle-orm/sqlite-core'
import type { GraphicsDatabase } from '../../../../server/db/graphicsClient'
import {
  graphicsJobs,
  type GraphicsJob as GraphicsJobRow,
} from '../../../../server/db/graphicsSchema'
import type { WorkerCapabilities, WorkerTaskKind } from '../../../../shared'
import { MODEL_ENGINES } from '../../../../shared/registry/views'
import { storedRecord } from '../../../../shared/storedJson'
import { telemetry } from '../../../../shared/telemetry'
import { MOST_LOSSES, nextTry } from '../retryPlan'
import { RunInputs } from '../roles/runInputs'
import { nowIso } from '../routes/timestamps'
import { FailedOn } from './failedOn'
import { parseModelSourceJson } from './parseModelSource'
import type { CurrentJob } from './sessionStore'

/** Queued jobs a free worker looks through for one whose engine it runs (oldest first). */
const OFFER_SCAN_LIMIT = 50

/**
 * Snapshot of a session held by the DO.  Carries only the bits needed
 * to decide whether the worker can take a given job — the actual WS
 * handle stays in the orchestrator's session map.
 */
export type ConnectedWorker = {
  readonly workerId: string
  readonly capabilities: WorkerCapabilities
  readonly currentJobId: string | null
  /** The studio holds this worker: it takes no new job (worker-pool.md, "Pausing a worker"). */
  readonly paused: boolean
  /** `Date.now()` at WS upgrade time: the tiebreaker among workers never offered a job. */
  readonly connectedAt: number
  /** `Date.now()` of the session's latest offer; unset until its first. Round robin goes by it. */
  readonly lastOfferedAt?: number
  /** Models the worker refused with `model_switched_off`, still held (worker-pool.md, "Outcomes"). */
  readonly refusedModels?: readonly string[]
  /** Models it has no memory for and is not asked for yet (`insufficient_memory`, the same section). */
  readonly shortOfMemoryFor?: readonly string[]
}

/** The fields of a queued job the matcher needs (no D1 row required). */
export type QueuedJob = {
  readonly jobId: string
  readonly gameId: string
  readonly model: string
  readonly vramGbEstimate: number
  /** Task kind: only a worker that takes it is offered the job. */
  readonly kind: WorkerTaskKind
  /**
   * JSON-encoded `ModelSource` of the job's row: its engine narrows the workers to those that run
   * it. `null` for a row without one, which any worker of the kind may be offered.
   */
  readonly modelSource: string | null
  /** An optional input its task has, which a worker must say it reads ({@link taskInputOf}). */
  readonly taskInput?: string | null | undefined
}

const INIT_AUDIO = 'initAudioUrl'

/** The optional input of a stored task that an older worker would ignore without a word. */
export const taskInputOf = (task: string | null): string | null =>
  storedRecord(task)[INIT_AUDIO] === undefined ? null : INIT_AUDIO

const readsInput = (
  capabilities: WorkerCapabilities,
  kind: string,
  input: string | null | undefined,
): boolean =>
  input === null || input === undefined || capabilities.taskInputs?.[kind]?.includes(input) === true

/**
 * A queued job as its row states it, the kind not yet checked: what the dispatcher is told of a
 * job (`doClient.ts`). `DoMessage.jobCreated` makes a `QueuedJob` of it, or refuses it.
 */
export type QueuedJobNotice = Omit<QueuedJob, 'kind' | 'taskInput'> & {
  readonly kind: string
  readonly taskInput: string | null
}

/** What a job asks of a worker, as its row states it. */
type WorkAsked = {
  readonly model: string | null
  readonly vramGbEstimate: number
  readonly kind: string
  readonly modelSource: string | null
  /** {@link QueuedJob.taskInput} */
  readonly taskInput?: string | null | undefined
}

/** What the dispatcher is told of a job that is back on the queue. */
const noticeOf = ({
  task,
  model,
  ...job
}: Omit<QueuedJobNotice, 'model' | 'taskInput'> & {
  readonly model: string | null
  readonly task: string | null
}): QueuedJobNotice => ({ ...job, model: model ?? '', taskInput: taskInputOf(task) })

function workerHandlesKind(capabilities: WorkerCapabilities, kind: string): boolean {
  // Workers without `taskKinds` declared default to image.  Once the worker fleet has caught up
  // the `?? ['image']` fallback can go.
  const advertised = capabilities.taskKinds ?? ['image']
  return advertised.some((each) => each === kind)
}

/**
 * The engine a job's model source names, when it names one. A worker that declares
 * `modelEngines` takes only jobs whose engine is among them (docs/specs/015-studio/worker-pool.md,
 * "Dispatch"); one that does not declare them takes any, as before.
 */
function engineOf(modelSource: string | null | undefined): string | undefined {
  return parseModelSourceJson(modelSource)?.engine
}

function workerRunsEngine(capabilities: WorkerCapabilities, engine: string | undefined): boolean {
  return engine === undefined || capabilities.modelEngines?.includes(engine) !== false
}

/**
 * Pick the worker that should receive an offer for `job`, or `null`
 * if none of the connected workers fit.
 *
 * Rules:
 *  - Must not be paused by the studio.
 *  - Must be available for work (`isAvailableForWork`: `autoEnabled`, its GPU not held by
 *    other work, and idle at the machine when it asks for `onlyWhenIdle`).
 *  - Must be idle (no `currentJobId`).
 *  - Must advertise the job's `kind` in `taskKinds`.
 *  - Must have a `vramThresholdGb` at least as large as
 *    `job.vramGbEstimate`.
 *  - When several workers fit, they take turns: the one offered a job least
 *    recently wins, a worker never offered one first, then the earliest
 *    connection (docs/specs/015-studio/worker-pool.md#dispatch). One job at a
 *    time therefore still spreads across every eligible worker.
 *
 * Model-name filtering is **not** part of selection any more — the
 * studio attaches a `modelSource` (download URLs + engine + CLI
 * args) to every offer, so the worker can fetch + serve any model
 * for any task kind it advertises.
 */
/**
 * Whether a worker takes work at all: `autoEnabled`, no other work holding its GPU, and, when it
 * asks to be used only while its person is away (`onlyWhenIdle`, experimental), only while it
 * reports `userPresence: 'idle'`.
 * An unknown presence counts as in use (docs/specs/015-studio/worker-pool.md, "Worker settings").
 */
export function isAvailableForWork(capabilities: WorkerCapabilities): boolean {
  if (!capabilities.autoEnabled || capabilities.gpuHeldByOthers === true) return false
  if (capabilities.onlyWhenIdle === true && capabilities.userPresence !== 'idle') return false
  return true
}

export type EligibilityDecision = {
  readonly workerId: string
  readonly eligible: boolean
  readonly reason: string
}

/** Why each worker can or cannot take `job`, in order: logged with every dispatch. */
export function explainEligibility(
  workers: readonly ConnectedWorker[],
  job: QueuedJob,
): EligibilityDecision[] {
  return workers.map((w) => ({ workerId: w.workerId, ...eligibilityOf(w, job) }))
}

/** The worker as it will be once what it does now is over: its job, other work on its GPU, its shortage. */
const onceFree = (w: ConnectedWorker): ConnectedWorker => ({
  ...w,
  currentJobId: null,
  shortOfMemoryFor: [],
  capabilities: { ...w.capabilities, gpuHeldByOthers: false },
})

function eligibilityOf(w: ConnectedWorker, job: WorkAsked): { eligible: boolean; reason: string } {
  if (w.paused) return { eligible: false, reason: 'paused by the studio' }
  if (w.capabilities.gpuHeldByOthers === true)
    return { eligible: false, reason: 'its GPU is held by other work' }
  if (!isAvailableForWork(w.capabilities))
    return { eligible: false, reason: 'not available for work' }
  if (w.currentJobId) return { eligible: false, reason: `busy with ${w.currentJobId}` }
  if (w.capabilities.vramThresholdGb < job.vramGbEstimate) {
    return {
      eligible: false,
      reason: `VRAM threshold ${w.capabilities.vramThresholdGb} GB under the job's ${job.vramGbEstimate} GB`,
    }
  }
  if (!workerHandlesKind(w.capabilities, job.kind)) {
    return { eligible: false, reason: `does not take ${job.kind} jobs` }
  }
  const engine = engineOf(job.modelSource)
  if (!workerRunsEngine(w.capabilities, engine)) {
    return { eligible: false, reason: `cannot run ${engine} models` }
  }
  if (!readsInput(w.capabilities, job.kind, job.taskInput)) {
    return { eligible: false, reason: `does not read the ${job.taskInput} of a ${job.kind} job` }
  }
  if (w.refusedModels?.includes(job.model ?? '')) {
    return { eligible: false, reason: `refused model ${job.model} (model_switched_off)` }
  }
  if (w.shortOfMemoryFor?.includes(job.model ?? '')) {
    return { eligible: false, reason: `short of memory for ${job.model} (insufficient_memory)` }
  }
  return { eligible: true, reason: 'eligible' }
}

/** A queued job with the workers it failed on. */
type TriedJob = Omit<WorkAsked, 'taskInput'> & {
  readonly task: string | null
  readonly failedOn: string | null
}

/**
 * Whether `workerId` leaves this job to another worker (worker-pool.md, "Another try, another
 * worker"): it failed on `workerId` lately, and another connected worker it did not fail on could
 * take it, now or once it is free. What breaks on one machine then does not spend every attempt there.
 */
export function isLeftToOthers(
  workers: readonly ConnectedWorker[],
  job: TriedJob,
  workerId: string,
  now: number,
): boolean {
  const failedOn = FailedOn.read(job.failedOn)
  if (!FailedOn.isRecent(failedOn, workerId, now)) return false
  const asked = { ...job, taskInput: taskInputOf(job.task) }
  return workers.some(
    (other) =>
      !FailedOn.isRecent(failedOn, other.workerId, now) &&
      eligibilityOf(onceFree(other), asked).eligible,
  )
}

/** Least recently offered first (never offered before any), then the earliest connection. */
const turnOrder = (first: ConnectedWorker, second: ConnectedWorker): number =>
  (first.lastOfferedAt ?? 0) - (second.lastOfferedAt ?? 0) || first.connectedAt - second.connectedAt

export function pickWorkerForJob(
  workers: readonly ConnectedWorker[],
  job: QueuedJob,
): ConnectedWorker | null {
  const eligible = workers.filter((w) => eligibilityOf(w, job).eligible)
  return eligible.toSorted(turnOrder)[0] ?? null
}

/**
 * Re-exports the drizzle-inferred row type so callers don't need to
 * cross the schema boundary.
 */
export type QueuedJobRow = GraphicsJobRow

/** The models that order what a worker is offered next, by what it refused and by what it made last. */
export type AskingOrder = {
  /** It is offered no job of these for now. */
  readonly notNow: readonly string[]
  /** Jobs of these come after every other job, in this order (worker-pool.md, "A worker short of memory"). */
  readonly last: readonly string[]
  /** Jobs of this one come before the others (worker-pool.md, "A machine stays with its model"). */
  readonly first: string | null
}

/** The order for a worker that refused nothing and stays with no model. */
export const ANY_MODEL: AskingOrder = { notNow: [], last: [], first: null }

/** Sorts the jobs of the models in `last` behind all others, in its order. */
const behindOthers = (last: readonly string[]): SQL[] => {
  if (last.length === 0) return []
  const turns = last.map((model, index) => sql`WHEN ${model} THEN ${index + 1}`)
  return [sql`CASE ${graphicsJobs.model} ${sql.join(turns, sql` `)} ELSE 0 END`]
}

/** Sorts the jobs of `first` before all others. */
const beforeOthers = (first: string | null): SQL[] =>
  first === null ? [] : [sql`CASE ${graphicsJobs.model} WHEN ${first} THEN 0 ELSE 1 END`]

/** What stands under `path` of a column with JSON; null where it is none, so that a stray row stops no scan. */
const inJson = (column: SQLiteColumn, path: string, read: 'json_extract' | 'json_type'): SQL =>
  sql`CASE WHEN json_valid(${column}) THEN ${sql.raw(read)}(${column}, ${path}) END`

/** Jobs of an engine the worker says it does not run (`workerRunsEngine`), or `undefined` when it says of none. */
const ofRunEngine = ({ modelEngines }: WorkerCapabilities): SQL | undefined => {
  if (modelEngines === undefined) return undefined
  const others = MODEL_ENGINES.filter((engine) => !modelEngines.includes(engine))
  if (others.length === 0) return undefined
  const engine = inJson(graphicsJobs.modelSource, '$.engine', 'json_extract')
  // Words in one text and not a list: SQLite looks a long list up in a table of its own, and D1 counts that as rows read.
  return sql`instr(${` ${others.join(' ')} `}, ' ' || coalesce(${engine}, '') || ' ') = 0`
}

/** Jobs without an input the worker would ignore (`readsInput`). */
const ofReadInput = (
  capabilities: WorkerCapabilities,
  kinds: readonly WorkerTaskKind[],
): SQL | undefined => {
  const blind = kinds.filter((kind) => !readsInput(capabilities, kind, INIT_AUDIO))
  if (blind.length === 0) return undefined
  const input = inJson(graphicsJobs.task, `$.${INIT_AUDIO}`, 'json_type')
  return sql`CASE WHEN ${graphicsJobs.kind} IN ${blind} THEN ${input} IS NULL ELSE 1 END`
}

/** The worker that asks and the time it is: where a job failed lately decides who has it next. */
export type AskedFrom = { readonly workerId: string; readonly now: number }

/**
 * Find the job the given worker takes next, or `null` if there is
 * nothing for it to do: the one that waited longest, jobs of the model
 * it stays with before the others and jobs of a model it has just
 * refused after them.  The caller is responsible for
 * `claimJobForWorker` afterwards.
 *
 * What the worker cannot do is left out by the query and not after it: else fifty such jobs hide all behind them. Every
 * queued job is read to be put in order in any case, so this reads no row more. Whether a job that failed here is left
 * to others takes the other workers to say. When it was so of all fifty, one more scan passes over those that did.
 */
export async function findQueuedJobForWorker(
  database: GraphicsDatabase,
  capabilities: WorkerCapabilities,
  asking: AskingOrder = ANY_MODEL,
  isLeftToOthersHere: (job: QueuedJobRow) => boolean = () => false,
  from: AskedFrom | null = null,
): Promise<QueuedJobRow | null> {
  if (!isAvailableForWork(capabilities)) return null
  const kinds = capabilities.taskKinds ?? ['image']
  if (kinds.length === 0) return null

  const scan = (besides?: SQL) =>
    database
      .select()
      .from(graphicsJobs)
      .where(
        and(
          eq(graphicsJobs.status, 'queued'),
          isNull(graphicsJobs.claimedBy),
          or(isNull(graphicsJobs.retryAt), lte(graphicsJobs.retryAt, nowIso())),
          lte(graphicsJobs.vramGbEstimate, capabilities.vramThresholdGb),
          // SQLite `IN` with an empty array errors out; we already
          // returned above when kinds is empty.
          sqlInKinds(kinds),
          ofRunEngine(capabilities),
          ofReadInput(capabilities, kinds),
          besides,
          // In the query, so jobs of a withheld model never fill the scan and hide the ones behind them.
          asking.notNow.length === 0
            ? undefined
            : or(isNull(graphicsJobs.model), notInArray(graphicsJobs.model, [...asking.notNow])),
        ),
      )
      // In the query too, for the same reason.
      .orderBy(
        ...behindOthers(asking.last),
        ...beforeOthers(asking.first),
        asc(graphicsJobs.queuedAt),
      )
      .limit(OFFER_SCAN_LIMIT)
      .all()
  const firstOf = (candidates: readonly QueuedJobRow[]) =>
    candidates.find(
      (job) =>
        workerRunsEngine(capabilities, engineOf(job.modelSource)) &&
        readsInput(capabilities, job.kind, taskInputOf(job.task)) &&
        !isLeftToOthersHere(job),
    ) ?? null
  const oldest = await scan()
  const found = firstOf(oldest)
  if (found !== null || from === null || oldest.length < OFFER_SCAN_LIMIT) return found
  return firstOf(await scan(FailedOn.isNotRecentSql(from.workerId, from.now)))
}

function sqlInKinds(kinds: readonly WorkerTaskKind[]) {
  return inArray(graphicsJobs.kind, [...kinds])
}

/**
 * Atomically claim a job for a worker.  Returns `true` iff the UPDATE
 * matched exactly one row — i.e. the job was still queued when the
 * statement ran.  Returns `false` on a lost race so the caller knows
 * to look for another candidate.
 */
export async function claimJobForWorker(
  database: GraphicsDatabase,
  args: { jobId: string; gameId: string; workerId: string },
): Promise<boolean> {
  const result = await database
    .update(graphicsJobs)
    .set({
      status: 'claimed',
      claimedBy: args.workerId,
      claimedAt: nowIso(),
      startedAt: nowIso(),
      lastWorkerId: args.workerId,
      retryAt: null,
      // A new attempt starts at no stage, whatever an earlier one named.
      progressJson: null,
      updatedAt: nowIso(),
    })
    .where(
      and(
        eq(graphicsJobs.gameId, args.gameId),
        eq(graphicsJobs.id, args.jobId),
        eq(graphicsJobs.status, 'queued'),
        isNull(graphicsJobs.claimedBy),
      ),
    )
    .run()
  return result.meta.changes === 1
}

/** The jobs `workerId` makes now; a finished job keeps the name of its worker and is none of them. */
const heldBy = (workerId: string): SQL | undefined =>
  and(eq(graphicsJobs.claimedBy, workerId), inArray(graphicsJobs.status, ['claimed', 'running']))

/**
 * The job while `workerId` makes it (worker-pool.md, "A claim that is over"). A worker's result arrives over HTTP, so
 * its session may hold a job that is finished, or that another worker makes by now: neither is the session's to give up.
 */
export const claimOn = (claim: { jobId: string; gameId: string; workerId: string }) =>
  and(
    eq(graphicsJobs.id, claim.jobId),
    eq(graphicsJobs.gameId, claim.gameId),
    heldBy(claim.workerId),
  )

/**
 * Give `workerId` back its claim on a job it still runs after its socket dropped (worker-pool.md,
 * "A job in flight across a reconnect"): one the row still holds, or one the drop released and
 * nobody took since. The attempt the release counted is taken off, since the same run goes on; a
 * queued job without a counted attempt was queued anew and is not that run. A job that had ended
 * because its machines went away goes on too: this one came back. `null` for any other row.
 */
export async function giveClaimBack(
  database: GraphicsDatabase,
  { jobId, workerId }: { jobId: string; workerId: string },
): Promise<CurrentJob | null> {
  const held = {
    jobId: graphicsJobs.id,
    gameId: graphicsJobs.gameId,
    attempts: graphicsJobs.attempts,
    model: graphicsJobs.model,
  }
  const [standing] = await database
    .select(held)
    .from(graphicsJobs)
    .where(and(eq(graphicsJobs.id, jobId), heldBy(workerId)))
  const [claim] =
    standing === undefined
      ? await database
          .update(graphicsJobs)
          .set({
            status: 'claimed',
            claimedBy: workerId,
            claimedAt: nowIso(),
            startedAt: nowIso(),
            attempts: sql`${graphicsJobs.attempts} - 1`,
            losses: sql`max(${graphicsJobs.losses} - 1, 0)`,
            retryAt: null,
            lastError: null,
            updatedAt: nowIso(),
          })
          .where(
            and(
              eq(graphicsJobs.id, jobId),
              or(
                eq(graphicsJobs.status, 'queued'),
                and(
                  eq(graphicsJobs.status, 'failed'),
                  gte(graphicsJobs.losses, MOST_LOSSES),
                  isNull(graphicsJobs.resolvedAt),
                ),
              ),
              isNull(graphicsJobs.claimedBy),
              eq(graphicsJobs.lastWorkerId, workerId),
              gte(graphicsJobs.attempts, 1),
            ),
          )
          .returning(held)
      : [standing]
  if (claim === undefined) return null
  const { model, ...rest } = claim
  return model === null ? rest : { ...rest, model }
}

/** Says in the log that a worker gave a job up that was no longer its; nothing was written then. */
export const noteClaimOver = (
  { meta }: { meta: { changes: number } },
  claim: { jobId: string; workerId: string },
): void => {
  if (meta.changes > 0) return
  const { jobId, workerId } = claim
  telemetry.trace('queue', 'a claim given up was over already', { jobId, workerId })
}

/** What a job says that ended because machines went away with it. */
const LOST_TOO_OFTEN =
  'Twice a machine went away while it made this, so no other machine gets it by itself. Retry starts it anew.'

const lossesOf = async (
  database: GraphicsDatabase,
  { jobId, gameId }: { jobId: string; gameId: string },
): Promise<number> => {
  const row = await database
    .select({ losses: graphicsJobs.losses })
    .from(graphicsJobs)
    .where(and(eq(graphicsJobs.gameId, gameId), eq(graphicsJobs.id, jobId)))
    .get()
  return row?.losses ?? 0
}

/**
 * Release a claim back to `queued` (so another worker can pick it up, at once or later), or to
 * `failed` when it had its last try, or cost a second machine its program (`nextTry`). A claim that
 * is over stays as it is (`claimOn`).
 *
 * Used when a connected worker drops mid-job, rejects an offer, or
 * fails with `retryable=true`.
 */
export async function releaseClaim(
  database: GraphicsDatabase,
  args: {
    jobId: string
    gameId: string
    workerId: string
    previousAttempts: number
    maxAttempts: number
    reason: string
    /** Its worker went away without a word. */
    isLost: boolean
  },
): Promise<void> {
  const now = Date.now()
  const losses = args.isLost ? (await lossesOf(database, args)) + 1 : 0
  const released = await database
    .update(graphicsJobs)
    .set({
      ...nextTry({ ...args, retryable: true, losses, now }),
      ...(args.isLost ? { losses } : {}),
      failedOn: FailedOn.with(args.workerId, now),
      lastError: losses >= MOST_LOSSES ? LOST_TOO_OFTEN : RunInputs.unsaid(args.reason),
      claimedBy: null,
      claimedAt: null,
      startedAt: null,
      queuedAt: nowIso(),
      updatedAt: nowIso(),
    })
    .where(claimOn(args))
    .run()
  noteClaimOver(released, args)
}

/**
 * Put every job `workerId` holds back on the queue without counting an attempt: losing its worker
 * is not the job's fault. Used when the operator deletes a worker. Returns the released jobs so
 * the caller can offer them to the remaining workers.
 */
export async function releaseClaimsHeldBy(
  database: GraphicsDatabase,
  workerId: string,
): Promise<QueuedJobNotice[]> {
  const released = await database
    .update(graphicsJobs)
    .set({
      status: 'queued',
      claimedBy: null,
      claimedAt: null,
      startedAt: null,
      updatedAt: nowIso(),
    })
    .where(heldBy(workerId))
    .returning({
      jobId: graphicsJobs.id,
      gameId: graphicsJobs.gameId,
      model: graphicsJobs.model,
      vramGbEstimate: graphicsJobs.vramGbEstimate,
      kind: graphicsJobs.kind,
      modelSource: graphicsJobs.modelSource,
      task: graphicsJobs.task,
    })
  return released.map(noticeOf)
}

/** A claim this fresh may be an offer still on its way to the worker: never settled as stale. */
export const STALE_CLAIM_GRACE_MS = 60_000

/**
 * A stale claim up to this old goes back on the queue; an older one fails. A day-old job is work
 * nobody is waiting on any more, and reviving months-old jobs would spend the GPU on them.
 */
export const STALE_CLAIM_REQUEUE_MAX_AGE_MS = 24 * 3_600_000

const STALE_CLAIM_ERROR =
  'The job lost its worker (a studio restart dropped the connection) over a day ago; not re-run'

/**
 * Settle the claims D1 still pins on `workerId` once the worker says it holds no job: they lost
 * their job, most often to a studio restart that dropped the socket without a close
 * (worker-pool.md, "Stale claims"). A claim older than the grace and at most a day old goes back on
 * the queue without counting an attempt; an older one, or one with no claim time, fails.
 */
export async function settleStaleClaimsHeldBy(
  database: GraphicsDatabase,
  workerId: string,
  now: number,
): Promise<{ requeued: QueuedJobNotice[]; failed: string[] }> {
  const graceCutoff = new Date(now - STALE_CLAIM_GRACE_MS).toISOString()
  const requeueCutoff = new Date(now - STALE_CLAIM_REQUEUE_MAX_AGE_MS).toISOString()
  const unclaimed = { claimedBy: null, claimedAt: null, startedAt: null, updatedAt: nowIso() }
  const requeued = await database
    .update(graphicsJobs)
    .set({ ...unclaimed, status: 'queued' })
    .where(
      and(
        heldBy(workerId),
        gte(graphicsJobs.claimedAt, requeueCutoff),
        lt(graphicsJobs.claimedAt, graceCutoff),
      ),
    )
    .returning({
      jobId: graphicsJobs.id,
      gameId: graphicsJobs.gameId,
      model: graphicsJobs.model,
      vramGbEstimate: graphicsJobs.vramGbEstimate,
      kind: graphicsJobs.kind,
      modelSource: graphicsJobs.modelSource,
      task: graphicsJobs.task,
    })
  const failed = await database
    .update(graphicsJobs)
    .set({ ...unclaimed, status: 'failed', lastError: STALE_CLAIM_ERROR })
    .where(
      and(
        heldBy(workerId),
        or(isNull(graphicsJobs.claimedAt), lt(graphicsJobs.claimedAt, requeueCutoff)),
      ),
    )
    .returning({ jobId: graphicsJobs.id })
  return {
    requeued: requeued.map(noticeOf),
    failed: failed.map((job) => job.jobId),
  }
}
