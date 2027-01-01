import { describe, expect, it, vi } from 'vitest'
import type { HostedCall } from '../../../../shared/hosted/calls'
import { anyInstanceOf, objectContaining, stringMatching } from '../../../../shared/kernel/testing'
import { PICTURE_SCHEMA } from '../../../../test/pictureParameters'
import { readRun, removalInstruction, runRole, type RunRoleDependencies } from './runRole'

const defaults = { remove: 'lama', change: 'flux-3', generate: 'z-image-turbo' }

const call = (over: Partial<HostedCall> = {}): HostedCall =>
  ({
    id: 'run-1',
    status: 'submitted',
    error: null,
    reason: null,
    assetName: '__prototype__/image/run-1',
    ...over,
  }) as HostedCall

const dependenciesWith = (over: Partial<RunRoleDependencies> = {}) => {
  const dependencies: RunRoleDependencies = {
    roles: { defaults: async () => defaults, overrides: async () => [] },
    enqueueLocal: vi.fn(async () => {}),
    putInput: vi.fn(async () => {}),
    gateway: {
      submit: vi.fn(async () => ({ ok: true as const, call: call() })),
      advance: vi.fn(async () => call()),
    },
    readLocalJob: vi.fn(async () => null),
    parameterSchemaOf: async (registryModelId) =>
      registryModelId === 'z-image-turbo-q4_k_m.gguf' ? PICTURE_SCHEMA : [],
    origin: 'https://studio.minis.gg',
    now: () => '2026-10-07T12:00:00.000Z',
    ...over,
  }
  return dependencies
}

const picture = { bytes: new Uint8Array([1]), width: 800, height: 600, contentType: 'image/webp' }

describe('runRole', () => {
  it('queues a local generate on the workers, under the game, with no price', async () => {
    const dependencies = dependenciesWith()
    const result = await runRole(dependencies, {
      role: 'generate',
      gameId: '__prototype__',
      modelId: null,
      runId: 'run-1',
      requestedBy: 'Webber',
      prompt: 'a busy harbour at dawn',
      seed: 7,
    })
    expect(result).toMatchObject({
      ok: true,
      run: { runId: 'run-1', route: 'local', status: 'queued' },
    })
    expect(dependencies.enqueueLocal).toHaveBeenCalledWith({
      jobId: 'run-1',
      gameId: '__prototype__',
      model: 'z-image-turbo-q4_k_m.gguf',
      prompt: 'a busy harbour at dawn',
      task: objectContaining({ kind: 'image', prompt: 'a busy harbour at dawn', seed: 7 }),
    })
  })

  it('renders a local generate at the size asked for, landscape by default', async () => {
    const dependencies = dependenciesWith()
    const base = {
      role: 'generate',
      gameId: '__prototype__',
      modelId: null,
      requestedBy: 'Webber',
      prompt: 'an owl',
      seed: 1,
    } as const
    await runRole(dependencies, { ...base, runId: 'run-square', size: 'square' })
    await runRole(dependencies, { ...base, runId: 'run-default' })
    await runRole(dependencies, { ...base, runId: 'run-small-square', size: 'small-square' })
    const tasks = vi.mocked(dependencies.enqueueLocal).mock.calls.map(([call]) => call.task)
    expect(tasks[0]).toMatchObject({ width: 1024, height: 1024 })
    expect(tasks[1]).toMatchObject({ width: 1184, height: 880 })
    expect(tasks[2]).toMatchObject({ width: 512, height: 512 })
  })

  it.each(['square', 'small-square'] as const)(
    'refuses a %s picture from a hosted model, which renders 4:3 only',
    async (size) => {
      const dependencies = dependenciesWith()
      const result = await runRole(dependencies, {
        role: 'generate',
        gameId: '__prototype__',
        modelId: 'flux-3',
        runId: `run-hosted-${size}`,
        requestedBy: 'Webber',
        prompt: 'an owl',
        size,
        seed: 1,
      })
      expect(result).toMatchObject({ ok: false, reason: 'invalid-request' })
      expect(dependencies.gateway.submit).not.toHaveBeenCalled()
    },
  )

  it('removes by name with Ideogram 4.6 dev: the picture as reference, no mask in its task', async () => {
    const dependencies = dependenciesWith()
    await runRole(dependencies, {
      role: 'remove',
      gameId: '__prototype__',
      modelId: 'ideogram-4.6-dev',
      runId: 'run-ideogram',
      requestedBy: 'Webber',
      instruction: 'the red bicycle',
      picture,
      mask: { bytes: new Uint8Array([2]) },
      box: { left: 0.1, top: 0.1, right: 0.3, bottom: 0.4 },
      seed: 3,
    })
    const [queued] = vi.mocked(dependencies.enqueueLocal).mock.calls[0] ?? []
    expect(queued).toMatchObject({
      model: 'ideogram-4.6-dev',
      task: {
        kind: 'image',
        prompt:
          'Remove the red bicycle and its shadow and reflection. Keep everything else in the image exactly the same.',
        refImageUrl: stringMatching(
          /^https:\/\/studio\.minis\.gg\/api\/v1\/playground\/run-input\/run-ideogram\/picture-\w{32}$/,
        ),
        seed: 3,
      },
    })
    expect(queued?.task).not.toHaveProperty('maskUrl')
    expect(queued?.task).not.toHaveProperty('initImageUrl')
  })

  it("stores a local removal's picture and mask for the worker, and points its task at them", async () => {
    const dependencies = dependenciesWith()
    await runRole(dependencies, {
      role: 'remove',
      gameId: '__prototype__',
      modelId: null,
      runId: 'run-2',
      requestedBy: 'Webber',
      instruction: 'the red bicycle',
      picture,
      mask: { bytes: new Uint8Array([2]) },
      box: { left: 0.1, top: 0.1, right: 0.3, bottom: 0.4 },
      seed: 1,
    })
    expect(dependencies.putInput).toHaveBeenCalledWith(
      stringMatching(/^__prototype__\/run-inputs\/run-2-picture-\w{32}$/),
      picture.bytes,
      'image/webp',
    )
    expect(dependencies.putInput).toHaveBeenCalledWith(
      stringMatching(/^__prototype__\/run-inputs\/run-2-mask-\w{32}$/),
      anyInstanceOf(Uint8Array),
      'image/png',
    )
    expect(dependencies.enqueueLocal).toHaveBeenCalledWith(
      objectContaining({
        model: 'lama-removal',
        task: objectContaining({
          initImageUrl: stringMatching(/\/run-input\/run-2\/picture-\w{32}$/),
          maskUrl: stringMatching(/\/run-input\/run-2\/mask-\w{32}$/),
        }),
      }),
    )
  })

  it('submits a hosted change through the gateway, under the caps, with its price', async () => {
    const dependencies = dependenciesWith()
    const result = await runRole(dependencies, {
      role: 'change',
      gameId: '__prototype__',
      modelId: null,
      runId: 'run-3',
      requestedBy: 'Webber',
      instruction: 'make the sky stormy',
      picture,
      seed: 3,
    })
    expect(result).toMatchObject({
      ok: true,
      run: { route: 'hosted', status: 'submitted', plan: { modelId: 'flux-3' } },
    })
    expect(dependencies.gateway.submit).toHaveBeenCalledWith(
      objectContaining({
        id: 'run-3',
        modelId: 'flux-3',
        mode: 'edit',
        assetName: '__prototype__/image/run-3',
        request: objectContaining({ instruction: 'make the sky stormy', mode: 'edit' }),
        pictures: { image: picture.bytes, mask: null },
      }),
    )
    expect(dependencies.enqueueLocal).not.toHaveBeenCalled()
  })

  it('says why a hosted call was refused, and runs nothing for a refused plan', async () => {
    const refused = dependenciesWith({
      gateway: {
        submit: vi.fn(async () => ({
          ok: false as const,
          reason: 'cap-reached' as const,
          message: 'BFL is at its €10 cap',
          call: null,
        })),
        advance: vi.fn(),
      },
    })
    expect(
      await runRole(refused, {
        role: 'change',
        gameId: 'x',
        modelId: null,
        runId: 'r',
        requestedBy: 'W',
        instruction: 'x',
        picture,
        seed: 1,
      }),
    ).toEqual({ ok: false, reason: 'cap-reached', message: 'BFL is at its €10 cap' })
    const dependencies = dependenciesWith()
    expect(
      await runRole(dependencies, {
        role: 'generate',
        gameId: 'x',
        modelId: 'lama',
        runId: 'r',
        requestedBy: 'W',
        prompt: 'p',
        seed: 1,
      }),
    ).toMatchObject({ ok: false, reason: 'wrong-mode' })
    expect(dependencies.enqueueLocal).not.toHaveBeenCalled()
  })
})

describe('runRole with parameters', () => {
  const generate = {
    role: 'generate',
    gameId: '__prototype__',
    modelId: null,
    runId: 'run-1',
    requestedBy: 'Webber',
    prompt: 'an owl',
    seed: 1,
  } as const

  it("carries the asked parameters as the task's options, checked against the model's schema", async () => {
    const dependencies = dependenciesWith()
    const result = await runRole(dependencies, {
      ...generate,
      parameters: { steps: 12, sampling_method: 'euler_a' },
    })
    expect(result).toMatchObject({ ok: true, run: { route: 'local' } })
    const [queued] = vi.mocked(dependencies.enqueueLocal).mock.calls[0] ?? []
    expect(queued?.task).toMatchObject({
      kind: 'image',
      options: { steps: 12, sampling_method: 'euler_a' },
    })
  })

  it("leaves the options off a task asked with none, so the caller's defaults alone apply", async () => {
    const dependencies = dependenciesWith()
    await runRole(dependencies, { ...generate, parameters: {} })
    await runRole(dependencies, { ...generate, runId: 'run-2' })
    const tasks = vi.mocked(dependencies.enqueueLocal).mock.calls.map(([call]) => call.task)
    expect(tasks[0]).not.toHaveProperty('options')
    expect(tasks[1]).not.toHaveProperty('options')
  })

  it.each([
    [{ seed_mode: 'fixed' }, 'seed_mode is no parameter of this model'],
    [{ steps: 0 }, 'Steps (steps) is a whole number from 1 to 150, not 0'],
    [{ steps: 'many' }, 'Steps (steps) is a whole number from 1 to 150, not "many"'],
  ])('refuses %j before queueing anything: %s', async (parameters, message) => {
    const dependencies = dependenciesWith()
    const result = await runRole(dependencies, { ...generate, parameters })
    expect(result).toMatchObject({ ok: false, reason: 'invalid-request' })
    expect(result.ok ? '' : result.message).toContain(message)
    expect(dependencies.enqueueLocal).not.toHaveBeenCalled()
  })

  it('refuses parameters for a model that takes none', async () => {
    const dependencies = dependenciesWith()
    const result = await runRole(dependencies, {
      ...generate,
      modelId: 'qwen-image-2512',
      parameters: { steps: 4 },
    })
    expect(result).toMatchObject({ ok: false, reason: 'invalid-request' })
    expect(result.ok ? '' : result.message).toContain('it takes none')
    expect(dependencies.enqueueLocal).not.toHaveBeenCalled()
  })

  it('refuses parameters for a model missing from the registry', async () => {
    const dependencies = dependenciesWith({ parameterSchemaOf: async () => null })
    const result = await runRole(dependencies, { ...generate, parameters: { steps: 4 } })
    expect(result).toEqual({
      ok: false,
      reason: 'invalid-request',
      message: 'z-image-turbo-q4_k_m.gguf is not in the model registry, so it takes no parameters',
    })
  })

  it("refuses parameters on a hosted route: its provider's settings are not the studio's", async () => {
    const dependencies = dependenciesWith()
    const result = await runRole(dependencies, {
      ...generate,
      modelId: 'flux-3',
      parameters: { steps: 4 },
    })
    expect(result).toEqual({
      ok: false,
      reason: 'invalid-request',
      message: 'flux-3 runs hosted and takes no parameters: pick a model the team runs to set them',
    })
    expect(dependencies.gateway.submit).not.toHaveBeenCalled()
  })
})

describe('readRun', () => {
  it('reads a local run from its job, and a hosted run from its call', async () => {
    const dependencies = dependenciesWith({
      readLocalJob: vi.fn(async () => ({
        status: 'done',
        lastError: null,
        gameId: '__prototype__',
        maker: null,
      })),
      gateway: {
        submit: vi.fn(),
        advance: vi.fn(async () => call({ status: 'failed', error: 'moderated' })),
      },
    })
    expect(await readRun(dependencies, { runId: 'run-1', route: 'local' })).toEqual({
      status: 'done',
      error: null,
      assetName: '__prototype__/image/run-1',
      startedAt: null,
    })
    expect(await readRun(dependencies, { runId: 'run-1', route: 'hosted' })).toEqual({
      status: 'failed',
      error: 'moderated',
      assetName: '__prototype__/image/run-1',
      startedAt: null,
    })
  })
})

describe('removalInstruction', () => {
  it('says "remove the <object>", whether or not the name came with its article', () => {
    expect(removalInstruction('tree')).toBe('remove the tree')
    expect(removalInstruction('the red bicycle')).toBe('remove the red bicycle')
    expect(removalInstruction('A vase ')).toBe('remove the vase')
  })
})
