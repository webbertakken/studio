/**
 * `yarn studio sfx` with a sound model (docs/specs/015-studio/music-and-sfx.md, "Sound effects";
 * agent-access.md, "Commands"): a studio worker makes the take, and `--wait` waits for it.
 */
import { mkdtemp, readFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { parseArgs } from '../args'
import { StudioClient, TokenFile } from '../client/index'
import { findCommand, type CommandContext } from '../registry'
import { SFX_WAIT_POLL_MS, sfxCommands } from './sfx'

const JOB_ID = '5fa1c0de-0000-4000-8000-000000000002'
const MODEL = 'stable-audio-3-small-sfx'
const WAV = new Uint8Array([0x52, 0x49, 0x46, 0x46])

const job = (status: string, version: number | null, error: string | null = null) => ({
  job: {
    id: JOB_ID,
    game: 'vehicle-td',
    prompt: 'a diesel engine idling',
    duration: 5,
    status,
    assetKey: version === null ? null : `vehicle-td/sound/${JOB_ID}/v${version}.wav`,
    audioUrl: null,
    error,
    createdAt: '2026-12-01T00:00:00.000Z',
    updatedAt: '2026-12-01T00:00:00.000Z',
    createdBy: 'u1',
    model: MODEL,
    seed: 42,
    loop: true,
    version,
  },
})

/** A studio whose job reads as each of `reads` in turn, the last one for good. */
const studio = (reads: ReadonlyArray<ReturnType<typeof job>>) => {
  const posts: Array<{ path: string; body: unknown }> = []
  const downloads: string[] = []
  let index = 0
  const fetchImpl: typeof fetch = async (url, init) => {
    const path = new URL(url instanceof Request ? url.url : url).pathname
    if (init?.method === 'POST') {
      posts.push({ path, body: typeof init.body === 'string' ? JSON.parse(init.body) : null })
      return Response.json({ id: JOB_ID, status: 'pending' }, { status: 202 })
    }
    if (path.includes('/assets/')) {
      downloads.push(path)
      return new Response(WAV)
    }
    const current = reads[Math.min(index, reads.length - 1)]
    index += 1
    return Response.json(current)
  }
  return { posts, downloads, fetchImpl }
}

const run = async (argv: ReadonlyArray<string>, fetchImpl: typeof fetch) => {
  const args = parseArgs(argv)
  const found = findCommand(sfxCommands, args.positionals)
  if (found === null) throw new Error(`no command ${argv.join(' ')}`)
  const said: string[] = []
  const context: CommandContext = {
    args,
    operands: found.operands,
    studio: 'https://studio.test',
    client: () => new StudioClient('https://studio.test', { get: async () => 'token' }, fetchImpl),
    tokenFile: new TokenFile(),
    fetchImpl,
    say: (line) => said.push(line),
    openBrowser: async () => false,
  }
  return { ...(await found.command.run(context)), said }
}

const GENERATE = ['sfx', 'generate', 'vehicle-td', '--prompt', 'a diesel engine idling']

afterEach(() => {
  vi.useRealTimers()
})

describe('sfx generate with a sound model', () => {
  it('sends the model, length, seed and loop, and names the pending job', async () => {
    const { posts, fetchImpl } = studio([job('pending', null)])

    const { lines } = await run(
      [...GENERATE, '--model', MODEL, '--duration', '5', '--seed', '42', '--loop'],
      fetchImpl,
    )

    expect(posts).toEqual([
      {
        path: '/api/v1/sfx/generate',
        body: {
          project: 'vehicle-td',
          prompt: 'a diesel engine idling',
          duration: 5,
          model: MODEL,
          seed: 42,
          loop: true,
        },
      },
    ])
    expect(lines[0]).toBe(`${JOB_ID} pending (yarn studio sfx jobs, or --wait, for its take)`)
  })

  it('with --wait, waits through pending and prints the take', async () => {
    vi.useFakeTimers()
    const { fetchImpl } = studio([job('pending', null), job('done', 1)])

    const running = run([...GENERATE, '--model', MODEL, '--wait'], fetchImpl)
    await vi.advanceTimersByTimeAsync(SFX_WAIT_POLL_MS)
    const { lines, said } = await running

    expect(said).toEqual(['  waiting: pending'])
    expect(lines).toEqual([`${JOB_ID} v1 vehicle-td/sound/${JOB_ID}/v1.wav`])
  })

  it("with --wait, fails with the worker's error", async () => {
    const { fetchImpl } = studio([job('failed', null, 'sa3-generate exited with exit 1')])

    await expect(run([...GENERATE, '--model', MODEL, '--wait'], fetchImpl)).rejects.toThrow(
      `Sound ${JOB_ID} failed: sa3-generate exited with exit 1`,
    )
  })

  it.each([
    ['a seed without a model', ['--seed', '1'], '--seed and --loop need --model'],
    ['a loop without a model', ['--loop'], '--seed and --loop need --model'],
    ['a fractional seed', ['--model', MODEL, '--seed', '1.5'], '--seed must be a whole number'],
    [
      'a loop that is no boolean',
      ['--model', MODEL, '--loop', 'often'],
      '--loop takes true or false',
    ],
    ['no length', ['--model', MODEL, '--duration', '0'], '--duration must be a number of seconds'],
  ])('refuses %s; nothing is sent', async (_name, flags, message) => {
    const { posts, fetchImpl } = studio([job('pending', null)])

    await expect(run([...GENERATE, ...flags], fetchImpl)).rejects.toThrow(message)

    expect(posts).toEqual([])
  })
})

describe('sfx regenerate of a sound-model job', () => {
  it('sends a new seed and loop and waits for the next version', async () => {
    const { posts, fetchImpl } = studio([job('done', 1), job('done', 2)])

    const { lines } = await run(
      ['sfx', 'regenerate', JOB_ID, '--seed', '7', '--loop', 'false', '--wait'],
      fetchImpl,
    )

    expect(posts).toEqual([
      { path: `/api/v1/sfx/jobs/${JOB_ID}/regenerate`, body: { seed: 7, loop: false } },
    ])
    expect(lines).toEqual([`${JOB_ID} v2 vehicle-td/sound/${JOB_ID}/v2.wav`])
  })
})

describe('sfx download of a sound-model job', () => {
  it("reads the take from the job's own folder and format", async () => {
    const { downloads, fetchImpl } = studio([job('done', 2)])
    const file = join(await mkdtemp(join(tmpdir(), 'studio-sfx-')), 'idle.wav')

    await run(['sfx', 'download', 'vehicle-td', JOB_ID, '1', '--out', file], fetchImpl)

    expect(downloads).toEqual([`/api/v1/sfx/assets/vehicle-td/sound/${JOB_ID}/v1.wav`])
    expect(new Uint8Array(await readFile(file))).toEqual(WAV)
  })

  it('refuses a job with no take yet', async () => {
    const { downloads, fetchImpl } = studio([job('pending', null)])

    await expect(
      run(['sfx', 'download', 'vehicle-td', JOB_ID, '1', '--out', '/tmp/x.wav'], fetchImpl),
    ).rejects.toThrow(`Job ${JOB_ID} of vehicle-td has no take yet`)
    expect(downloads).toEqual([])
  })
})
