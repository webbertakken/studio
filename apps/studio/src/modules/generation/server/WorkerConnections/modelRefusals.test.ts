import { describe, expect, it } from 'vitest'
import type { WorkerCapabilities } from '../../../../shared'
import { ModelRefusals, REFUSED_MODEL_TTL_MS } from './modelRefusals'

const SOUND = 'stable-audio-3-small-sfx'

const announced = (overrides: Partial<WorkerCapabilities> = {}): WorkerCapabilities => ({
  machineName: 'pc',
  username: 'webber',
  agentVersion: '0.5.0',
  engine: 'sd-cpp',
  vramTotalGb: 24,
  vramThresholdGb: 20,
  autoEnabled: true,
  autoStart: true,
  supportedModels: ['synthetic', SOUND],
  taskKinds: ['image', 'sound'],
  modelEngines: ['sd-cpp', 'sa3-cpp'],
  ...overrides,
})

describe('ModelRefusals (worker-pool.md, model_switched_off)', () => {
  it('holds a refused model', () => {
    const refusals = ModelRefusals.refuse(undefined, SOUND, 1000)

    expect(ModelRefusals.active(refusals, 1000)).toEqual([SOUND])
  })

  it('forgets a refusal after REFUSED_MODEL_TTL_MS', () => {
    const refusals = ModelRefusals.refuse(undefined, SOUND, 1000)

    expect(ModelRefusals.active(refusals, 1000 + REFUSED_MODEL_TTL_MS - 1)).toEqual([SOUND])
    expect(ModelRefusals.active(refusals, 1000 + REFUSED_MODEL_TTL_MS)).toEqual([])
  })

  it('drops expired refusals when it records a new one', () => {
    const old = ModelRefusals.refuse(undefined, 'old-model', 0)

    const refusals = ModelRefusals.refuse(old, SOUND, REFUSED_MODEL_TTL_MS)

    expect(refusals).toEqual({ [SOUND]: REFUSED_MODEL_TTL_MS })
  })

  it('reads no refusals as none', () => {
    expect(ModelRefusals.active(undefined, 0)).toEqual([])
  })

  it.each([
    ['task kinds', { taskKinds: ['image'] as const }],
    ['model engines', { modelEngines: ['sd-cpp'] }],
    ['supported models', { supportedModels: ['synthetic'] }],
  ])('sees a change of announced %s', (_name, change) => {
    expect(ModelRefusals.announcedChanged(announced(), announced(change))).toBe(true)
  })

  it('sees no change when only the rest of a heartbeat moves', () => {
    const after = announced({ userPresence: 'idle', vramThresholdGb: 12 })

    expect(ModelRefusals.announcedChanged(announced(), after)).toBe(false)
  })

  it('sees no change in a reordered list', () => {
    const after = announced({ supportedModels: [SOUND, 'synthetic'] })

    expect(ModelRefusals.announcedChanged(announced(), after)).toBe(false)
  })

  it.each([
    [{ [SOUND]: 1000 }, true],
    [{}, true],
    [{ [SOUND]: '1000' }, false],
    [[SOUND], false],
    [null, false],
  ])('reads %o from an attachment as well formed: %s', (value, wellFormed) => {
    expect(ModelRefusals.isWellFormed(value)).toBe(wellFormed)
  })
})
