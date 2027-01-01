import { chmod, mkdtemp, readFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { TokenFile, type StoredAgentToken } from './client/index'
import { COMMANDS } from './commands/index'
import { callerFolder, runCli } from './main'
import { tokensOf } from './output'
import { helpText } from './registry'

const STUDIO = 'https://studio.test'

const stored: StoredAgentToken = {
  version: 1,
  studio: STUDIO,
  tokenId: 'a1b2c3d4-0000-0000-0000-000000000000',
  label: 'agent-cli',
  accessToken: 'msa_secret_access',
  accessExpiresAt: '2999-01-01T00:00:00.000Z',
  refreshToken: 'msr_secret_refresh',
  refreshExpiresAt: '2999-01-01T00:00:00.000Z',
}

type Route = (body: unknown) => Response
let routes: Record<string, Route>
let sent: {
  method: string
  path: string
  body: unknown
  authorization: string | undefined
  form?: FormData | undefined
}[]
let tokenFile: TokenFile
let out: string[]
let error: string[]

const run = (...argv: string[]) =>
  runCli([...argv, '--studio', STUDIO], {
    out: (text) => out.push(text),
    error: (text) => error.push(text),
    fetchImpl: vi.fn(async (url: string, init?: RequestInit) => {
      const path = url.replace(STUDIO, '')
      const method = init?.method ?? 'GET'
      const body = typeof init?.body === 'string' ? (JSON.parse(init.body) as unknown) : null
      const headers = (init?.headers ?? {}) as Record<string, string>
      const form = init?.body instanceof FormData ? init.body : undefined
      sent.push({ method, path, body, authorization: headers.authorization, form })
      const route = routes[`${method} ${path}`]
      return route ? route(body) : Response.json({ error: 'not found' }, { status: 404 })
    }) as unknown as typeof fetch,
    tokenFile,
    openBrowser: async () => false,
  })

beforeEach(async () => {
  tokenFile = new TokenFile(join(await mkdtemp(join(tmpdir(), 'studio-cli-')), 'token'))
  await tokenFile.write(stored)
  out = []
  error = []
  sent = []
  routes = {
    'GET /api/v1/generation/jobs/j1': () =>
      Response.json({ id: 'j1', status: 'done', gameId: 'adhoc', kind: 'image' }),
  }
})

describe('yarn studio help', () => {
  it('lists every command within its token budget', async () => {
    expect(await run('help')).toBe(0)
    for (const command of COMMANDS) expect(out[0]).toContain(command.path.join(' '))
    // About 30 tokens a command: the budget grows by a line's worth when a command is added.
    expect(tokensOf(helpText(COMMANDS))).toBeLessThan(3265)
  })

  it('explains one command with its flags', async () => {
    await run('help', 'defaults', 'set')
    expect(out[0]).toContain('--reason')
  })

  it('refuses an unknown command with the fix', async () => {
    expect(await run('sets', 'delete')).toBe(2)
    expect(error).toEqual([
      'Unknown command: sets delete; nothing was sent',
      'fix: yarn studio help',
    ])
  })
})

describe('auth', () => {
  it('asks for a sign-in when there is no token', async () => {
    await tokenFile.remove()
    expect(await run('jobs', 'list')).toBe(4)
    expect(error).toContain('fix: yarn studio auth login')
    expect(sent).toEqual([])
  })

  it('asks nobody to approve a sign-in whose token has no place', async () => {
    await chmod(tokenFile.path, 0o644)

    expect(await run('auth', 'login')).toBe(4)
    expect(error.join('\n')).toContain('readable by others')
    expect(error.join('\n')).not.toContain(stored.accessToken)
    expect(sent).toEqual([])
  })

  it('describes the agent without printing its tokens', async () => {
    routes['GET /api/v1/agents/me'] = () =>
      Response.json({
        actor: {
          kind: 'agent',
          uid: 'u1',
          label: 'agent-cli (on behalf of 7d3e91ab)',
          tokenId: stored.tokenId,
        },
        role: 'member',
        token: {
          id: stored.tokenId,
          label: 'agent-cli',
          uidHash: '7d3e91ab',
          createdAt: '2026-10-04T10:00:00.000Z',
          lastUsedAt: null,
          accessExpiresAt: stored.accessExpiresAt,
          refreshExpiresAt: stored.refreshExpiresAt,
          revokedAt: null,
        },
      })

    expect(await run('auth', 'status')).toBe(0)

    expect(out[0]).toContain('actor    agent agent-cli (on behalf of 7d3e91ab)')
    expect(out[0]).toContain('role     member')
    expect(out.join()).not.toMatch(/msa_|msr_/)
  })

  it('revokes the token and deletes the file on logout', async () => {
    routes[`DELETE /api/v1/agents/tokens/${stored.tokenId}`] = () => Response.json({ token: {} })

    expect(await run('auth', 'logout')).toBe(0)

    expect(out).toEqual([`- token a1b2c3d4 revoked; ${tokenFile.path} deleted`])
    expect(await tokenFile.read()).toBeNull()
  })

  it('signs in through the device flow and stores the token', async () => {
    await tokenFile.remove()
    routes['POST /api/v1/agents/logins'] = () =>
      Response.json(
        {
          loginId: 'l1',
          deviceCode: 'msd_x',
          userCode: 'BCDF-GHJK',
          verificationUrl: `${STUDIO}/agents?code=BCDF-GHJK`,
          expiresAt: 'T',
          intervalMs: 0,
        },
        { status: 201 },
      )
    routes['POST /api/v1/agents/logins/l1/poll'] = () =>
      Response.json({ ...stored, tokenId: stored.tokenId })

    expect(await run('auth', 'login')).toBe(0)

    expect(error[0]).toBe(`Approve code BCDF-GHJK in the studio: ${STUDIO}/agents?code=BCDF-GHJK`)
    expect((await tokenFile.read())?.accessToken).toBe('msa_secret_access')
    expect(out.join()).not.toMatch(/msa_|msr_/)
  })
})

describe('--json', () => {
  it("prints the studio's answer for machines", async () => {
    routes['GET /api/v1/generation/models'] = () =>
      Response.json({
        models: [
          {
            id: 'm1',
            displayName: 'M',
            kind: 'image',
            engine: 'sd-cpp',
            vramGbEstimate: 8,
            enabled: true,
          },
        ],
      })
    expect(await run('models', 'list', '--json')).toBe(0)
    expect(JSON.parse(out[0] ?? '')).toMatchObject({ models: [{ id: 'm1' }] })
  })
})

describe('yarn studio defaults', () => {
  it('lists the global default of each role and the overrides', async () => {
    routes['GET /api/v1/generation/model-roles'] = () =>
      Response.json({
        defaults: { remove: 'flux2-klein-4b', change: 'flux-3', generate: null },
        overrides: [],
        records: { remove: null, change: null, generate: null },
        judges: {
          judge_sound: { modelId: 'harbour-judge', since: '2026-12-30', by: 'owner' },
          judge_music: null,
        },
      })
    expect(await run('defaults', 'get')).toBe(0)
    const lines = out[0]?.split('\n') ?? []
    expect(lines.some((line) => /^remove +flux2-klein-4b$/.test(line))).toBe(true)
    expect(lines.some((line) => /^generate +-$/.test(line))).toBe(true)
    expect(lines.some((line) => /^judge_sound +harbour-judge$/.test(line))).toBe(true)
    expect(lines.some((line) => /^judge_music +-$/.test(line))).toBe(true)
    expect(lines.at(-1)).toBe('No project overrides.')
  })

  it('shows one project: its setting and the model it uses', async () => {
    routes['GET /api/v1/generation/model-roles/projects/findTheDifferences'] = () =>
      Response.json({
        projectId: 'findTheDifferences',
        roles: {
          remove: {
            override: null,
            resolved: { modelId: 'flux2-klein-4b', source: 'global' },
            plan: { ok: false, message: 'No model is chosen to generate' },
          },
          change: {
            override: 'gemini',
            resolved: { modelId: 'gemini', source: 'override' },
            plan: { ok: false, message: 'No model is chosen to generate' },
          },
          generate: {
            override: null,
            resolved: null,
            plan: { ok: false, message: 'No model is chosen to generate' },
          },
        },
      })
    expect(await run('defaults', 'get', '--project', 'findTheDifferences')).toBe(0)
    const lines = out[0]?.split('\n') ?? []
    expect(lines.some((line) => /^change +gemini +gemini \(override\)$/.test(line))).toBe(true)
    expect(lines.some((line) => /^generate +Global default +No model chosen$/.test(line))).toBe(
      true,
    )
  })

  it('sets a global default with its reason', async () => {
    routes['PUT /api/v1/generation/model-roles/defaults/change'] = () =>
      Response.json({ role: 'change', modelId: 'flux-3', changed: true })
    expect(await run('defaults', 'set', 'change', 'flux-3', '--reason', 'bench winner')).toBe(0)
    expect(sent.at(-1)).toMatchObject({
      method: 'PUT',
      path: '/api/v1/generation/model-roles/defaults/change',
      body: { modelId: 'flux-3', reason: 'bench winner' },
    })
  })

  it('clears a project override back to the global default', async () => {
    routes['PUT /api/v1/generation/model-roles/projects/findTheDifferences/change'] = () =>
      Response.json({ projectId: 'findTheDifferences', roles: {} })
    expect(
      await run(
        'defaults',
        'set',
        'change',
        'global',
        '--project',
        'findTheDifferences',
        '--reason',
        'back to global',
      ),
    ).toBe(0)
    expect(sent.at(-1)?.body).toEqual({ modelId: null, reason: 'back to global' })
  })

  it('refuses without a reason, an unknown role, and global without a project; nothing is sent', async () => {
    expect(await run('defaults', 'set', 'change', 'flux-3')).toBe(2)
    expect(await run('defaults', 'set', 'erase', 'flux-3', '--reason', 'x')).toBe(2)
    expect(await run('defaults', 'set', 'change', 'global', '--reason', 'x')).toBe(2)
    expect(sent).toEqual([])
  })

  it('shows the change without sending it on a dry run', async () => {
    expect(
      await run(
        'defaults',
        'set',
        'generate',
        'flux2-klein-9b',
        '--reason',
        'cheaper',
        '--dry-run',
      ),
    ).toBe(0)
    expect(out[0]).toContain('would ~ global generate -> flux2-klein-9b')
    expect(sent).toEqual([])
  })
})

describe('yarn studio sfx', () => {
  const JOB_ID = '5fa1c0de-0000-0000-0000-000000000001'

  it('generates a sound effect for a game and names its job and version', async () => {
    routes['POST /api/v1/sfx/generate'] = () =>
      Response.json(
        { id: JOB_ID, status: 'done', assetKey: `chess/sfx/${JOB_ID}/v1.mp3`, version: 1 },
        { status: 201 },
      )
    expect(
      await run('sfx', 'generate', 'chess', '--prompt', 'A wooden tap', '--duration', '0.5'),
    ).toBe(0)
    expect(sent.at(-1)).toMatchObject({
      method: 'POST',
      path: '/api/v1/sfx/generate',
      body: { project: 'chess', prompt: 'A wooden tap', duration: 0.5 },
    })
    expect(out[0]).toBe(`${JOB_ID} v1 chess/sfx/${JOB_ID}/v1.mp3`)
  })

  it('leaves the duration to the provider when none is given', async () => {
    routes['POST /api/v1/sfx/generate'] = () =>
      Response.json({ id: JOB_ID, status: 'done', assetKey: 'k', version: 1 }, { status: 201 })
    expect(await run('sfx', 'generate', 'chess', '--prompt', 'A wooden tap')).toBe(0)
    expect(sent.at(-1)?.body).toEqual({ project: 'chess', prompt: 'A wooden tap' })
  })

  it('refuses a missing prompt or a duration outside 0.5 to 30 seconds; nothing is sent', async () => {
    expect(await run('sfx', 'generate', 'chess')).toBe(2)
    expect(await run('sfx', 'generate', 'chess', '--prompt', 'x', '--duration', '0.4')).toBe(2)
    expect(await run('sfx', 'generate', 'chess', '--prompt', 'x', '--duration', 'long')).toBe(2)
    expect(await run('sfx', 'generate', '--prompt', 'x')).toBe(2)
    expect(sent).toEqual([])
  })

  const sfxJobRecord = {
    game: 'chess',
    audioUrl: null,
    createdAt: '2026-10-04T10:00:00.000Z',
    updatedAt: '2026-10-04T10:00:00.000Z',
    createdBy: 'u1',
    model: null,
    seed: null,
    loop: null,
  }

  /** The ElevenLabs job the regenerate and download commands read first. */
  const storedJob = () =>
    Response.json({
      job: {
        id: JOB_ID,
        status: 'done',
        duration: 0.5,
        prompt: 'A wooden tap',
        assetKey: `chess/sfx/${JOB_ID}/v1.mp3`,
        version: 1,
        error: null,
        ...sfxJobRecord,
      },
    })

  it('regenerates a job as its next version, with a new prompt and duration', async () => {
    routes[`GET /api/v1/sfx/jobs/${JOB_ID}`] = storedJob
    routes[`POST /api/v1/sfx/jobs/${JOB_ID}/regenerate`] = () =>
      Response.json({
        id: JOB_ID,
        status: 'done',
        assetKey: `chess/sfx/${JOB_ID}/v2.mp3`,
        version: 2,
      })
    expect(await run('sfx', 'regenerate', JOB_ID, '--prompt', 'Softer', '--duration', '0.6')).toBe(
      0,
    )
    expect(sent.at(-1)?.body).toEqual({ prompt: 'Softer', duration: 0.6 })
    expect(out[0]).toBe(`${JOB_ID} v2 chess/sfx/${JOB_ID}/v2.mp3`)
  })

  it('regenerates with the stored prompt and duration when none are given', async () => {
    routes[`GET /api/v1/sfx/jobs/${JOB_ID}`] = storedJob
    routes[`POST /api/v1/sfx/jobs/${JOB_ID}/regenerate`] = () =>
      Response.json({ id: JOB_ID, status: 'done', assetKey: 'k', version: 3 })
    expect(await run('sfx', 'regenerate', JOB_ID)).toBe(0)
    expect(sent.at(-1)?.body).toEqual({})
  })

  it("lists a game's jobs, newest first, failures with their error", async () => {
    routes['GET /api/v1/sfx/jobs?project=chess'] = () =>
      Response.json({
        jobs: [
          {
            id: JOB_ID,
            status: 'done',
            duration: 0.5,
            prompt: 'A wooden tap',
            assetKey: `chess/sfx/${JOB_ID}/v1.mp3`,
            version: 1,
            error: null,
            ...sfxJobRecord,
          },
          {
            id: 'f00d',
            status: 'failed',
            duration: null,
            prompt: 'A chime',
            assetKey: null,
            version: null,
            error: 'quota',
            ...sfxJobRecord,
          },
        ],
      })
    expect(await run('sfx', 'jobs', 'chess')).toBe(0)
    const lines = out[0]?.split('\n') ?? []
    expect(
      lines.some((line) =>
        new RegExp(`^${JOB_ID} +elevenlabs +done +v1 +0.5 +- +A wooden tap$`).test(line),
      ),
    ).toBe(true)
    expect(
      lines.some((line) => /^f00d +elevenlabs +failed +- +- +- +A chime \(quota\)$/.test(line)),
    ).toBe(true)
  })

  it('says so when a game has no jobs', async () => {
    routes['GET /api/v1/sfx/jobs?project=chess'] = () => Response.json({ jobs: [] })
    expect(await run('sfx', 'jobs', 'chess')).toBe(0)
    expect(out[0]).toBe('No sound effects for chess.')
  })

  it('downloads one version of a job to a file', async () => {
    const audio = new Uint8Array([0x49, 0x44, 0x33])
    routes[`GET /api/v1/sfx/jobs/${JOB_ID}`] = storedJob
    routes[`GET /api/v1/sfx/assets/chess/sfx/${JOB_ID}/v2.mp3`] = () => new Response(audio)
    const file = join(await mkdtemp(join(tmpdir(), 'studio-sfx-')), 'move-1.raw.mp3')
    expect(await run('sfx', 'download', 'chess', JOB_ID, '2', '--out', file)).toBe(0)
    expect(new Uint8Array(await readFile(file))).toEqual(audio)
    expect(out[0]).toBe(`${file} (3 bytes)`)
  })

  it('refuses a download without a file or with a version that is not a whole number', async () => {
    expect(await run('sfx', 'download', 'chess', JOB_ID, '2')).toBe(2)
    expect(await run('sfx', 'download', 'chess', JOB_ID, 'latest', '--out', '/tmp/x.mp3')).toBe(2)
    expect(sent).toEqual([])
  })
})

describe('playground generate', () => {
  const image = (status: string) => ({
    id: 'img-1',
    parentId: null,
    origin: 'generate',
    prompt: 'a cat',
    role: 'generate',
    modelId: 'z-image-turbo-q4_k_m.gguf',
    route: 'local',
    status,
    error: status === 'failed' ? 'the worker gave up' : null,
    asset: status === 'done' ? '__prototype__/image/img-1' : null,
    picturePath: status === 'done' ? '/api/v1/playground/images/img-1/picture' : null,
    width: 1184,
    height: 880,
    estimateMicroUsd: 0,
    shape: null,
    startedAt: null,
    createdAt: '2026-10-11T10:00:00.000Z',
  })

  it('generates on the given model, waits for the picture and saves it', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'studio-generate-'))
    routes['POST /api/v1/playground/images/generate'] = () =>
      Response.json({ image: image('pending') }, { status: 202 })
    routes['GET /api/v1/playground/images/img-1'] = () => Response.json({ image: image('done') })
    routes['GET /api/v1/playground/images/img-1/picture'] = () =>
      new Response(new Uint8Array([1, 2, 3]))

    const code = await run(
      'playground',
      'generate',
      '--prompt',
      'a cat',
      '--model',
      'z-image-turbo-q4_k_m.gguf',
      '--out',
      join(dir, 'cat.png'),
    )

    expect(code).toBe(0)
    expect(sent.find((request) => request.method === 'POST')?.body).toEqual({
      prompt: 'a cat',
      modelId: 'z-image-turbo-q4_k_m.gguf',
    })
    expect([...(await readFile(join(dir, 'cat.png')))]).toEqual([1, 2, 3])
    expect(out.join('\n')).toContain('img-1')
  })

  it('fails with the worker error when the picture fails, and needs a prompt', async () => {
    routes['POST /api/v1/playground/images/generate'] = () =>
      Response.json({ image: image('pending') }, { status: 202 })
    routes['GET /api/v1/playground/images/img-1'] = () => Response.json({ image: image('failed') })
    expect(await run('playground', 'generate', '--prompt', 'a cat')).toBe(1)
    expect(error.join('\n')).toContain('the worker gave up')
    expect(await run('playground', 'generate')).toBe(2)
  })
})

describe('callerFolder', () => {
  // agent-access.md, The studio CLI, Paths: a relative path is the caller's.
  it('is the folder yarn was run in', () => {
    expect(
      callerFolder({ STUDIO_CALLER_FOLDER: '/home/agent/repo' }, '/home/agent/repo/apps/studio'),
    ).toBe('/home/agent/repo')
  })

  it('is the current folder when the CLI runs without yarn', () => {
    expect(callerFolder({}, '/home/agent/repo/apps/studio')).toBe('/home/agent/repo/apps/studio')
  })
})
