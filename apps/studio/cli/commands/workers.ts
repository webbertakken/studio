/**
 * `workers list`, `workers pause <id> --reason <text>`, `workers resume <id> [--reason <text>]` and
 * `workers remove <id>`: the studio's worker pool and its hold (docs/specs/009-generation/worker-pool.md#vocabulary).
 * A pause is a withdrawal, so it carries a reason the studio keeps on the worker and in the audit log
 * (docs/specs/007-team/team.md). Pausing, resuming and removing are admin routes.
 */

import { RESOLVE_PREFIX_MIN } from '../../src/shared/agentAccess/index'
import { Codec } from '../../src/shared/kernel'
import type { WorkerView } from '../../src/shared/types/worker'
import { decodeWorkerList } from '../../src/shared/types/workerDecoders'
import { StudioError, type StudioClient } from '../client/index'
import { shortId, table, when } from '../output'
import { operand, textFlag, usage, type Command, type CommandContext } from '../registry'

const API = '/api/v1/generation/workers'

const listWorkers = async (client: StudioClient): Promise<WorkerView[]> =>
  (await client.getJson(API, decodeWorkerList)).workers

const holdText = (worker: WorkerView): string => {
  if (worker.paused !== true) return '-'
  const by = worker.pausedBy ? ` by ${worker.pausedBy}` : ''
  const reason = worker.pauseReason ? ` · reason: ${worker.pauseReason}` : ''
  return `paused ${when(worker.pausedAt)}${by}${reason}`
}

/** The worker a reference names: a whole id or a unique prefix of at least four characters. */
const resolveWorker = (workers: ReadonlyArray<WorkerView>, reference: string): WorkerView => {
  const prefix = reference.toLowerCase()
  const matches = workers.filter((worker) => worker.id.toLowerCase().startsWith(prefix))
  const [sole, ...others] = matches
  if (sole === undefined) {
    throw new StudioError('notFound', `No worker starts with ${reference}; nothing was sent`, {
      fix: 'yarn studio workers list',
    })
  }
  if (others.length > 0) {
    const candidates = matches.map((worker) => `${shortId(worker.id)} ${worker.machineName}`)
    throw usage(
      `${reference} names ${matches.length} workers: ${candidates.join('; ')}`,
      'give more characters of the id',
    )
  }
  return sole
}

/** Refuses a reference too short to name a worker, before any request. */
const requirePrefix = (reference: string): void => {
  if (reference.length < RESOLVE_PREFIX_MIN) {
    throw usage(
      `"${reference}" is no worker id: give at least ${RESOLVE_PREFIX_MIN} of its characters`,
      'yarn studio workers list',
    )
  }
}

const yesNo = (value: boolean): string => (value ? 'yes' : 'no')

/** Pauses or resumes one worker, echoing the change; `--dry-run` reads the list only. */
const setHold = async (
  context: CommandContext,
  command: Command,
  paused: boolean,
): Promise<{ lines: string[]; json: unknown }> => {
  const reference = operand(context, command, 0, 'worker id')
  const reason = textFlag(context, 'reason')
  if (paused && reason === null) {
    throw usage(
      'A reason is required to pause a worker',
      `yarn studio workers pause ${reference} --reason "<why>"`,
    )
  }
  requirePrefix(reference)
  const client = context.client()
  const worker = resolveWorker(await listWorkers(client), reference)
  const change = `~ ${shortId(worker.id)} ${worker.machineName} paused ${yesNo(worker.paused === true)} -> ${yesNo(paused)}${reason ? ` · reason: ${reason}` : ''}`
  if (context.args.flags['dry-run'] === true) {
    return {
      lines: [`would ${change} (dry run; nothing was sent)`],
      json: { dryRun: true, workerId: worker.id, paused, reason },
    }
  }
  const answer = await client.patchJson(
    `${API}/${encodeURIComponent(worker.id)}`,
    reason === null ? { paused } : { paused, reason },
    Codec.unknown,
  )
  return { lines: [change], json: answer }
}

const workersListCommand: Command = {
  path: ['workers', 'list'],
  usage: '',
  summary: 'the studio workers: status, VRAM, last seen, hold and its reason',
  run: async (context) => {
    const workers = await listWorkers(context.client())
    return {
      lines:
        workers.length === 0
          ? ['No workers.']
          : table(
              workers.map((worker) => [
                shortId(worker.id),
                worker.machineName,
                worker.status,
                `${Math.round(worker.vramTotalGb)} GB`,
                worker.freshnessSeconds === null
                  ? 'never seen'
                  : `seen ${worker.freshnessSeconds}s ago`,
                holdText(worker),
              ]),
            ),
      json: { workers },
    }
  },
}

const workersPauseCommand: Command = {
  path: ['workers', 'pause'],
  usage: '<id> --reason <text>',
  summary: 'hold a worker: it finishes its job, gets no new one (admin)',
  flags: {
    reason: 'why (required): kept on the worker and in the audit log',
    'dry-run': 'show the change only',
  },
  run: (context) => setHold(context, workersPauseCommand, true),
}

const workersResumeCommand: Command = {
  path: ['workers', 'resume'],
  usage: '<id> [--reason <text>]',
  summary: "lift a worker's hold: it is offered work again (admin)",
  flags: { reason: 'why (optional): kept in the audit log', 'dry-run': 'show the change only' },
  run: (context) => setHold(context, workersResumeCommand, false),
}

const removalAnswer = Codec.object({ releasedJobIds: Codec.array(Codec.string) })

/** Refuses a worker that may still take or run a job: a pause is what stops one that is there. */
const requireGone = (worker: WorkerView): void => {
  const pauseFirst = `yarn studio workers pause ${shortId(worker.id)} --reason "<why>"`
  if (worker.status === 'online' || worker.status === 'idle') {
    throw usage(
      `${worker.machineName} is ${worker.status}: a worker is removed while it is offline`,
      pauseFirst,
    )
  }
  if (worker.currentJobId !== null) {
    throw usage(`${worker.machineName} still holds job ${worker.currentJobId}`, pauseFirst)
  }
}

const workersRemoveCommand: Command = {
  path: ['workers', 'remove'],
  usage: '<id>',
  summary: 'remove an offline worker: it must register again to return (admin)',
  flags: { 'dry-run': 'show the change only' },
  run: async (context) => {
    const reference = operand(context, workersRemoveCommand, 0, 'worker id')
    requirePrefix(reference)
    const client = context.client()
    const worker = resolveWorker(await listWorkers(client), reference)
    requireGone(worker)
    const change = `- ${shortId(worker.id)} ${worker.machineName}`
    if (context.args.flags['dry-run'] === true) {
      return {
        lines: [`would ${change} (dry run; nothing was sent)`],
        json: { dryRun: true, workerId: worker.id },
      }
    }
    const { releasedJobIds } = await client.deleteJson(
      `${API}/${encodeURIComponent(worker.id)}`,
      removalAnswer,
    )
    const released =
      releasedJobIds.length === 0
        ? ''
        : ` · back in the queue: ${releasedJobIds.map((jobId) => shortId(jobId)).join(', ')}`
    return { lines: [`${change}${released}`], json: { workerId: worker.id, releasedJobIds } }
  },
}

export const workerCommands: ReadonlyArray<Command> = [
  workersListCommand,
  workersPauseCommand,
  workersResumeCommand,
  workersRemoveCommand,
]
