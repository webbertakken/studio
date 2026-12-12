/**
 * Studio-wide reads: `models list`, `jobs list | show`.
 */

import { Codec } from '../../src/shared/kernel'
import { decodeGlobalJobs } from '../../src/shared/types/queueDecoders'
import { StudioError } from '../client/index'
import { shortId, table, when } from '../output'
import { operand, textFlag, usage, type Command } from '../registry'

/** `GET /api/v1/generation/models`: the registry, each model by the columns `models list` shows. */
const MODEL_ROWS = Codec.object({
  models: Codec.array(
    Codec.object({
      id: Codec.string,
      displayName: Codec.string,
      kind: Codec.string,
      engine: Codec.string,
      vramGbEstimate: Codec.number,
      enabled: Codec.boolean,
    }),
  ),
})

const jobsPath = (project: string | null, status: string | null): string => {
  const query = new URLSearchParams()
  // The queue files each job under its project; the stored column is still named `game`.
  if (project) query.set('game', project)
  if (status) query.set('status', status)
  const text = query.toString()
  return `/api/v1/generation/jobs/all${text ? `?${text}` : ''}`
}

const jobsCommand: Command = {
  path: ['jobs', 'list'],
  usage: '[--project <id>] [--status <s>]',
  summary: 'generation jobs, newest first (at most 500)',
  flags: { project: 'a project id', status: 'queued, claimed, running, done or failed' },
  run: async (context) => {
    const project = textFlag(context, 'project')
    const { jobs } = await context
      .client()
      .getJson(jobsPath(project, textFlag(context, 'status')), decodeGlobalJobs)
    const shown = jobs.slice(0, 50)
    return {
      lines: [
        ...table(
          shown.map((job) => [
            shortId(job.id),
            job.status,
            job.gameId,
            job.model ?? '-',
            when(job.updatedAt),
            job.lastError ? `error: ${job.lastError.slice(0, 60)}` : '',
          ]),
        ),
        ...(jobs.length > shown.length
          ? [
              `… ${jobs.length - shown.length} more; narrow with --project or --status, or use --json`,
            ]
          : []),
        ...(jobs.length === 0 ? ['No jobs.'] : []),
      ],
      json: { jobs },
    }
  },
}

const jobShowCommand: Command = {
  path: ['jobs', 'show'],
  usage: '<id> [--project <id>]',
  summary: 'one job: status, model, attempts, timings, error, prompt',
  flags: { project: "the job's project, to search fewer jobs" },
  run: async (context) => {
    const reference = operand(context, jobShowCommand, 0, 'job id')
    const project = textFlag(context, 'project')
    const { jobs } = await context.client().getJson(jobsPath(project, null), decodeGlobalJobs)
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
    return {
      lines: [
        `${job.id}  ${job.status}  ${job.gameId}  ${job.kind}`,
        `model     ${job.model ?? '-'} (${job.vramGbEstimate} GB)`,
        `attempts  ${job.attempts}, worker ${job.claimedBy ?? '-'}`,
        `times     claimed ${when(job.claimedAt)}, started ${when(job.startedAt)}, done ${when(job.completedAt)}`,
        ...(job.lastError ? [`error     ${job.lastError}`] : []),
        ...(job.prompt ? [`prompt    ${job.prompt}`] : []),
      ],
      json: job,
    }
  },
}

export const studioCommands: ReadonlyArray<Command> = [
  {
    path: ['models', 'list'],
    usage: '[--kind <image|music|...>]',
    summary: 'the model registry: id, kind, engine, VRAM, enabled',
    flags: { kind: 'only models of this kind' },
    run: async (context) => {
      const kind = textFlag(context, 'kind')
      const { models } = await context
        .client()
        .getJson(
          `/api/v1/generation/models${kind ? `?kind=${encodeURIComponent(kind)}` : ''}`,
          MODEL_ROWS,
        )
      return {
        lines:
          models.length > 0
            ? table(
                models.map((model) => [
                  model.id,
                  model.kind,
                  model.engine,
                  `${model.vramGbEstimate} GB`,
                  model.enabled ? 'enabled' : 'disabled',
                ]),
              )
            : ['No models.'],
        json: { models },
      }
    },
  },
  jobsCommand,
  jobShowCommand,
]
