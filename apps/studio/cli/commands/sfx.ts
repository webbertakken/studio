/**
 * `sfx generate|regenerate|jobs|download`: a project's sound effects through the studio's SFX module
 * (docs/specs/015-studio/music-and-sfx.md). Each take is a version of its job's asset, so a shipped
 * file names its job and version and is reproducible from storage. Without `--model` ElevenLabs
 * makes the take at once; with a `sound` model a studio worker makes it, and `--wait` waits for it.
 */

import { writeFile } from 'node:fs/promises'
import { Codec, sleep, type Decoded } from '../../src/shared/kernel'
import { decodeSfxJobAnswer, decodeSfxJobs, type SfxJobRecord } from '../../src/shared/sfx/jobs'
import { SOUND_MODEL_ID, SoundLimits } from '../../src/shared/types/sound'
import { StudioError, type StudioClient } from '../client/index'
import { table } from '../output'
import { operand, textFlag, usage, type Command, type CommandContext } from '../registry'

const API = '/api/v1/sfx'

/** ElevenLabs' accepted durations (seconds), as the generate route checks them. */
const DURATION = { min: 0.5, max: 30 } as const

/** How often `--wait` reads a worker's take: a sound takes seconds once its model is loaded. */
export const SFX_WAIT_POLL_MS = 2000

/** How long a bare `--wait` waits: a fresh worker first downloads the model's 1.71 GB. */
const WAIT_DEFAULT_SECONDS = 600

/** A take ElevenLabs made at once: the job, its status and the stored asset version. */
const SFX_TAKE = Codec.object({
  id: Codec.string,
  status: Codec.string,
  assetKey: Codec.string,
  version: Codec.number,
})

/** A take a worker will make: the job and its status. */
const SFX_QUEUED = Codec.object({ id: Codec.string, status: Codec.literal('pending') })

const SFX_ANSWER = Codec.union(SFX_TAKE, SFX_QUEUED)

type SfxAnswer = Decoded<typeof SFX_ANSWER>

const takeLine = (id: string, version: number, assetKey: string): string =>
  `${id} v${version} ${assetKey}`

/** The `--duration` flag in seconds, null when absent, or a usage error. */
const durationOf = (context: CommandContext, fix: string, model: string | null): number | null => {
  const value = textFlag(context, 'duration')
  if (value === null) return null
  const seconds = Number(value)
  // A sound model's own bound is the studio's to check: it knows the model's longest sound.
  const fits = model === null ? seconds >= DURATION.min && seconds <= DURATION.max : seconds > 0
  if (!Number.isFinite(seconds) || !fits) {
    throw usage(
      model === null
        ? `--duration must be ${DURATION.min} to ${DURATION.max} seconds, not ${value}`
        : `--duration must be a number of seconds above 0, not ${value}`,
      fix,
    )
  }
  return seconds
}

/** The `--seed` flag, null when absent, or a usage error. */
const seedOf = (context: CommandContext, fix: string): number | null => {
  const value = textFlag(context, 'seed')
  if (value === null) return null
  const seed = Number(value)
  if (!/^\d+$/.test(value) || seed > SoundLimits.maxSeed) {
    throw usage(`--seed must be a whole number from 0 to ${SoundLimits.maxSeed}, not ${value}`, fix)
  }
  return seed
}

/** The `--loop` flag: bare or `true` loops, `false` does not, null when absent. */
const loopOf = (context: CommandContext, fix: string): boolean | null => {
  const value = context.args.flags.loop
  if (value === undefined) return null
  if (value === true || value === 'true') return true
  if (value === 'false') return false
  throw usage(`--loop takes true or false, not ${value}`, fix)
}

/** `--wait` in seconds (bare: the default), null without it, or a usage error. */
const waitSecondsOf = (context: CommandContext, fix: string): number | null => {
  const wait = context.args.flags.wait
  if (wait === undefined) return null
  const seconds = typeof wait === 'string' ? Number(wait) : WAIT_DEFAULT_SECONDS
  if (!Number.isFinite(seconds) || seconds <= 0) {
    throw usage(`--wait ${String(wait)} is no number of seconds`, fix)
  }
  return seconds
}

const readJob = async (client: StudioClient, id: string): Promise<SfxJobRecord> =>
  (await client.getJson(`${API}/jobs/${encodeURIComponent(id)}`, decodeSfxJobAnswer)).job

/** Read the job until its take is done or failed, or `seconds` pass. */
const settle = async (
  context: CommandContext,
  client: StudioClient,
  id: string,
  seconds: number,
): Promise<SfxJobRecord> => {
  const until = Date.now() + seconds * 1000
  for (;;) {
    const job = await readJob(client, id)
    if (job.status === 'done') return job
    if (job.status === 'failed') {
      throw new StudioError('unexpected', `Sound ${id} failed: ${job.error ?? 'no reason given'}`, {
        fix: `yarn studio sfx regenerate ${id}`,
      })
    }
    if (Date.now() >= until) {
      throw new StudioError('unexpected', `Sound ${id} is not made after ${seconds}s`, {
        fix: `yarn studio sfx jobs ${job.game}, then wait again`,
      })
    }
    context.say(`  waiting: ${job.status}`)
    await sleep(SFX_WAIT_POLL_MS)
  }
}

/** The answer's line, waiting for a worker's take when asked to. */
const answered = async (
  context: CommandContext,
  client: StudioClient,
  answer: SfxAnswer,
  waitSeconds: number | null,
) => {
  if ('assetKey' in answer) {
    return { lines: [takeLine(answer.id, answer.version, answer.assetKey)], json: answer }
  }
  if (waitSeconds === null) {
    return {
      lines: [`${answer.id} pending (yarn studio sfx jobs, or --wait, for its take)`],
      json: answer,
    }
  }
  const job = await settle(context, client, answer.id, waitSeconds)
  return {
    lines: [takeLine(job.id, job.version ?? 0, job.assetKey ?? '')],
    json: { id: job.id, status: job.status, assetKey: job.assetKey, version: job.version },
  }
}

const DURATION_FLAG = `seconds of audio: ElevenLabs ${DURATION.min} to ${DURATION.max} (it picks when absent); a sound model up to its longest (${SoundLimits.defaultSeconds} when absent)`
const WAIT_FLAG = `wait for a worker's take and print it (default ${WAIT_DEFAULT_SECONDS}s)`

const generateCommand: Command = {
  path: ['sfx', 'generate'],
  usage: '<project> --prompt <text> [--model <id>] (help lists the rest)',
  summary: 'generate a sound effect for a project',
  flags: {
    prompt: 'what the sound is',
    duration: DURATION_FLAG,
    model: `a sound model run on a studio worker, such as ${SOUND_MODEL_ID} (ElevenLabs when absent)`,
    seed: "a sound model take's seed: the same seed and words give the same sound (random when absent)",
    loop: 'a sound model take that ends where it starts (true or false; bare is true)',
    wait: WAIT_FLAG,
  },
  run: async (context) => {
    const game = operand(context, generateCommand, 0, 'project')
    const fix = `yarn studio sfx generate vehicle-td --prompt "A diesel engine idling" --model ${SOUND_MODEL_ID} --duration 5 --loop`
    const prompt = textFlag(context, 'prompt')
    if (prompt === null) throw usage('Missing --prompt', fix)
    const model = textFlag(context, 'model')
    const duration = durationOf(context, fix, model)
    const seed = seedOf(context, fix)
    const loop = loopOf(context, fix)
    if (model === null && (seed !== null || loop !== null)) {
      throw usage('--seed and --loop need --model: ElevenLabs takes neither', fix)
    }
    const waitSeconds = waitSecondsOf(context, `${fix} --wait 600`)
    const client = context.client()
    const answer = await client.postJson(
      `${API}/generate`,
      {
        project: game,
        prompt,
        ...(duration === null ? {} : { duration }),
        ...(model === null ? {} : { model }),
        ...(seed === null ? {} : { seed }),
        ...(loop === null ? {} : { loop }),
      },
      SFX_ANSWER,
    )
    return answered(context, client, answer, waitSeconds)
  },
}

const regenerateCommand: Command = {
  path: ['sfx', 'regenerate'],
  usage: '<jobId> [--prompt <text>] (help lists the rest)',
  summary: "a job's next take, as its next version",
  flags: {
    prompt: 'a new prompt (the stored one when absent)',
    duration: DURATION_FLAG,
    seed: "a sound model take's seed (a fresh random one when absent)",
    loop: "whether a sound model take loops (the job's when absent)",
    wait: WAIT_FLAG,
  },
  run: async (context) => {
    const jobId = operand(context, regenerateCommand, 0, 'job id')
    const fix = `yarn studio sfx regenerate ${jobId} --duration 2`
    const prompt = textFlag(context, 'prompt')
    const seed = seedOf(context, fix)
    const loop = loopOf(context, fix)
    const waitSeconds = waitSecondsOf(context, `${fix} --wait 600`)
    const client = context.client()
    // The job's model sets which flags and lengths apply; the studio checks them again.
    const { model } = await readJob(client, jobId)
    const duration = durationOf(context, fix, model)
    if (model === null && (seed !== null || loop !== null)) {
      throw usage('--seed and --loop need a job with a sound model: ElevenLabs takes neither', fix)
    }
    const answer = await client.postJson(
      `${API}/jobs/${encodeURIComponent(jobId)}/regenerate`,
      {
        ...(prompt === null ? {} : { prompt }),
        ...(duration === null ? {} : { duration }),
        ...(seed === null ? {} : { seed }),
        ...(loop === null ? {} : { loop }),
      },
      SFX_ANSWER,
    )
    return answered(context, client, answer, waitSeconds)
  },
}

const jobsCommand: Command = {
  path: ['sfx', 'jobs'],
  usage: '<project>',
  summary: "a project's sound-effect jobs, newest first",
  run: async (context) => {
    const game = operand(context, jobsCommand, 0, 'project')
    const view = await context
      .client()
      .getJson(`${API}/jobs?project=${encodeURIComponent(game)}`, decodeSfxJobs)
    if (view.jobs.length === 0) return { lines: [`No sound effects for ${game}.`], json: view }
    return {
      lines: table([
        ['job', 'model', 'status', 'version', 'seconds', 'seed', 'prompt'],
        ...view.jobs.map((job) => [
          job.id,
          job.model ?? 'elevenlabs',
          job.status,
          job.version === null ? '-' : `v${job.version}`,
          job.duration === null ? '-' : String(job.duration),
          job.seed === null ? '-' : String(job.seed),
          job.error === null ? job.prompt : `${job.prompt} (${job.error})`,
        ]),
      ]),
      json: view,
    }
  },
}

const downloadCommand: Command = {
  path: ['sfx', 'download'],
  usage: '<project> <jobId> <version> --out <file>',
  summary: "save one version of a job's audio",
  flags: { out: 'the file to write' },
  run: async (context) => {
    const game = operand(context, downloadCommand, 0, 'project')
    const jobId = operand(context, downloadCommand, 1, 'job id')
    const version = operand(context, downloadCommand, 2, 'version')
    const fix = `yarn studio sfx download ${game} ${jobId} 1 --out /tmp/sound.wav`
    const out = textFlag(context, 'out')
    if (out === null) throw usage('Missing --out', fix)
    if (!/^[1-9]\d*$/.test(version))
      throw usage(`The version is a whole number, not ${version}`, fix)
    const client = context.client()
    const job = await readJob(client, jobId)
    // A job's takes share one folder and format: the latest take's key names both.
    const latest = job.game === game ? job.assetKey : null
    if (latest === null) {
      throw usage(`Job ${jobId} of ${game} has no take yet`, `yarn studio sfx jobs ${game}`)
    }
    const audio = await client.download(
      `${API}/assets/${latest.replace(/\/v\d+\.(\w+)$/, `/v${version}.$1`)}`,
    )
    await writeFile(out, audio)
    return {
      lines: [`${out} (${audio.byteLength} bytes)`],
      json: { file: out, bytes: audio.byteLength },
    }
  },
}

export const sfxCommands: ReadonlyArray<Command> = [
  generateCommand,
  regenerateCommand,
  jobsCommand,
  downloadCommand,
]
