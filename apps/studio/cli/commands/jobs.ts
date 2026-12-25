/**
 * `jobs list | show | resolve`: the generation queue (docs/specs/009-generation/generation-queue.md).
 * A failed job marked resolved keeps who, when and why; `jobs list` leaves it out unless `--resolved`
 * asks, and `jobs show` finds it.
 */

import { Codec } from '../../src/shared/kernel'
import { decodeGlobalJobs, decodeJobCounts } from '../../src/shared/types/queueDecoders'
import type { GlobalJobView } from '../../src/shared/types/worker'
import { StudioError, type StudioClient } from '../client/index'
import { shortId, table, when } from '../output'
import { operand, textFlag, usage, type Command } from '../registry'

const API = '/api/v1/generation/jobs'
const RESOLVED_FILTERS = ['include', 'only'] as const
type ResolvedFilter = (typeof RESOLVED_FILTERS)[number]

const ResolveAnswer = Codec.object({
  resolved: Codec.array(Codec.string),
  unchanged: Codec.array(Codec.string),
})

type JobsQuery = {
  readonly project: string | null
  readonly status?: string | null
  readonly resolved?: ResolvedFilter
}

const queryText = (query: JobsQuery): string => {
  const search = new URLSearchParams()
  if (query.project) search.set('project', query.project)
  if (query.status) search.set('status', query.status)
  if (query.resolved) search.set('resolved', query.resolved)
  const text = search.toString()
  return text ? `?${text}` : ''
}

const listJobs = async (client: StudioClient, query: JobsQuery): Promise<GlobalJobView[]> =>
  (await client.getJson(`${API}/all${queryText(query)}`, decodeGlobalJobs)).jobs

/** How many jobs the whole queue holds for a query, whatever the list shows of them. */
const countJobs = async (client: StudioClient, query: JobsQuery): Promise<number> =>
  (await client.getJson(`${API}/counts${queryText(query)}`, decodeJobCounts)).counts.reduce(
    (total, each) => total + each.jobs,
    0,
  )

const resolutionText = (job: GlobalJobView): string | null =>
  job.resolvedAt === null
    ? null
    : `${when(job.resolvedAt)} by ${job.resolvedBy ?? '-'}: ${job.resolution ?? '-'}`

const resolvedFilter = (value: string | null): ResolvedFilter | undefined => {
  if (value === null) return undefined
  const filter = RESOLVED_FILTERS.find((candidate) => candidate === value)
  if (filter === undefined) {
    throw usage(`--resolved is ${RESOLVED_FILTERS.join(' or ')}`, 'yarn studio help jobs list')
  }
  return filter
}

const jobsListCommand: Command = {
  path: ['jobs', 'list'],
  usage: '[--project <id>] [--status <s>] [--resolved include|only]',
  summary: 'the newest generation jobs and how many there are; resolved failures only when asked',
  flags: {
    project: 'a project id',
    status: 'queued, claimed, running, done or failed',
    resolved: 'include: resolved failures too; only: resolved failures alone',
  },
  run: async (context) => {
    const resolved = resolvedFilter(textFlag(context, 'resolved'))
    const client = context.client()
    const query: JobsQuery = {
      project: textFlag(context, 'project'),
      status: textFlag(context, 'status'),
      ...(resolved ? { resolved } : {}),
    }
    const [jobs, total] = await Promise.all([listJobs(client, query), countJobs(client, query)])
    const shown = jobs.slice(0, 50)
    return {
      lines: [
        ...table(
          shown.map((job) => {
            const resolution = resolutionText(job)
            return [
              shortId(job.id),
              job.status,
              job.gameId,
              job.model ?? '-',
              when(job.updatedAt),
              resolution
                ? `resolved ${resolution}`
                : job.lastError
                  ? `error: ${job.lastError.slice(0, 60)}`
                  : '',
            ]
          }),
        ),
        ...(total > shown.length
          ? [
              `… ${total - shown.length} more of ${total}; narrow with --project or --status, or use --json`,
            ]
          : []),
        ...(jobs.length === 0 ? ['No jobs.'] : []),
      ],
      json: { jobs, total },
    }
  },
}

const jobShowCommand: Command = {
  path: ['jobs', 'show'],
  usage: '<id> [--project <id>]',
  summary: 'one job: status, model, attempts, timings, error, resolution, prompt',
  flags: { project: "the job's project, to search fewer jobs" },
  run: async (context) => {
    const reference = operand(context, jobShowCommand, 0, 'job id')
    const jobs = await listJobs(context.client(), {
      project: textFlag(context, 'project'),
      resolved: 'include',
    })
    const matches = jobs.filter((candidate) => candidate.id.startsWith(reference))
    const [job, ...others] = matches
    if (job === undefined) {
      throw new StudioError('notFound', `No job starts with ${reference} among the latest 500`, {
        fix: 'yarn studio jobs list',
      })
    }
    if (others.length > 0) {
      throw usage(
        `${reference} is ambiguous: ${matches.map((candidate) => shortId(candidate.id)).join(', ')}`,
        'give more characters of the id',
      )
    }
    const resolution = resolutionText(job)
    return {
      lines: [
        `${job.id}  ${job.status}  ${job.gameId}  ${job.kind}`,
        `model     ${job.model ?? '-'} (${job.vramGbEstimate} GB)`,
        `attempts  ${job.attempts}, worker ${job.lastWorkerId ?? '-'}`,
        `times     claimed ${when(job.claimedAt)}, started ${when(job.startedAt)}, done ${when(job.completedAt)}`,
        ...(job.lastError ? [`error     ${job.lastError}`] : []),
        ...(resolution ? [`resolved  ${resolution}`] : []),
        ...(job.prompt ? [`prompt    ${job.prompt}`] : []),
      ],
      json: job,
    }
  },
}

/** The open failure each reference names: a whole id or a unique prefix. */
const failuresNamed = (
  failures: ReadonlyArray<GlobalJobView>,
  references: ReadonlyArray<string>,
): GlobalJobView[] =>
  references.map((reference) => {
    const matches = failures.filter((failure) => failure.id.startsWith(reference))
    const exact = matches.find((failure) => failure.id === reference)
    const [sole, ...others] = exact ? [exact] : matches
    if (sole === undefined) {
      throw new StudioError(
        'notFound',
        `No open failure starts with ${reference} among the latest 500; nothing was sent`,
        { fix: 'yarn studio jobs list --status failed' },
      )
    }
    if (others.length > 0) {
      throw usage(
        `${reference} names ${matches.length} failures: ${matches.map((failure) => failure.id).join(', ')}`,
        'give more characters of the id',
      )
    }
    return sole
  })

const plural = (count: number): string => `${count} job${count === 1 ? '' : 's'}`

const jobsResolveCommand: Command = {
  path: ['jobs', 'resolve'],
  usage: '<id>... --reason <text> [--project <id>] [--dry-run]',
  summary: 'mark failed jobs resolved (fixed, superseded or no fault): kept, left out of lists',
  flags: {
    reason: 'why (required): fixed, superseded or no fault, with the fix',
    project: 'the jobs’ project, to search fewer jobs',
    'dry-run': 'show what would be resolved only',
  },
  run: async (context) => {
    const reason = textFlag(context, 'reason')
    if (reason === null) {
      throw usage(
        'A reason is required to resolve a failure',
        'yarn studio jobs resolve <id> --reason "<why>"',
      )
    }
    operand(context, jobsResolveCommand, 0, 'job id')
    const client = context.client()
    const failures = await listJobs(client, {
      project: textFlag(context, 'project'),
      status: 'failed',
    })
    const named = failuresNamed(failures, [...new Set(context.operands)])
    const ids = [...new Set(named.map((failure) => failure.id))]
    if (context.args.flags['dry-run'] === true) {
      return {
        lines: [
          `would resolve ${plural(ids.length)}: ${reason} (dry run; nothing was sent)`,
          ...named.map((failure) => `  ${failure.id}  ${failure.gameId}  ${failure.model ?? '-'}`),
        ],
        json: { dryRun: true, ids, reason },
      }
    }
    const answer = await client.postJson(`${API}/resolve`, { ids, reason }, ResolveAnswer)
    return {
      lines: [
        `resolved ${plural(answer.resolved.length)}: ${reason}`,
        ...(answer.unchanged.length > 0
          ? [`unchanged (not failed, or resolved already): ${answer.unchanged.join(', ')}`]
          : []),
      ],
      json: answer,
    }
  },
}

export const jobCommands: ReadonlyArray<Command> = [
  jobsListCommand,
  jobShowCommand,
  jobsResolveCommand,
]
