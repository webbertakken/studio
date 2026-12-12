import { anyNumber } from '../kernel/testing'
import { describe, expect, it } from 'vitest'
import { FLUX_3_PRICE_CHANGE } from '../hosted/prices'
import { planRun, roleOfPrompt } from './planRun'

const defaults = {
  remove: 'gpt-image-2-5-flare',
  change: 'flux-3',
  generate: 'gemini-nano-banana-2-1',
}
const at = '2026-10-07T12:00:00.000Z'

describe('planRun', () => {
  it('runs the global default for a game with no override, hosted with its listed price', () => {
    expect(
      planRun({ role: 'generate', gameId: '__prototype__', modelId: null, at }, defaults, []),
    ).toEqual({
      ok: true,
      plan: {
        role: 'generate',
        mode: 'generate',
        modelId: 'gemini-nano-banana-2-1',
        source: 'global',
        route: 'hosted',
        provider: 'replicate',
        estimateUsd: anyNumber(),
      },
    })
  })

  // FLUX 3's launch price ended on 8 October 2026; a plan prices the run at the moment it is
  // made, so the studio shows the price the run will be charged.
  it('prices a hosted run at the moment of the request', () => {
    const fluxAt = (when: string) =>
      planRun({ role: 'change', gameId: 'x', modelId: 'flux-3', at: when }, defaults, [])
    const before = fluxAt(new Date(Date.parse(FLUX_3_PRICE_CHANGE) - 1).toISOString())
    const after = fluxAt(FLUX_3_PRICE_CHANGE)

    expect(before.ok && before.plan.estimateUsd).toBe(0.024)
    expect(after.ok && after.plan.estimateUsd).toBe(0.048)
  })

  it('prefers the operator choice, then the game override', () => {
    const overrides = [{ gameId: 'findTheDifferences', role: 'remove' as const, modelId: 'lama' }]
    const chosen = planRun(
      { role: 'remove', gameId: 'findTheDifferences', modelId: 'flux2-klein-4b', at },
      defaults,
      overrides,
    )
    expect(chosen).toMatchObject({
      ok: true,
      plan: { modelId: 'flux2-klein-4b', source: 'chosen', route: 'local', estimateUsd: 0 },
    })
    const overridden = planRun(
      { role: 'remove', gameId: 'findTheDifferences', modelId: null, at },
      defaults,
      overrides,
    )
    expect(overridden).toMatchObject({
      ok: true,
      plan: { modelId: 'lama', source: 'override', route: 'local' },
    })
  })

  it('refuses a model whose route does not take the role, an unknown model, and no model at all', () => {
    expect(planRun({ role: 'generate', gameId: 'x', modelId: 'lama', at }, defaults, [])).toEqual({
      ok: false,
      reason: 'wrong-mode',
      message: 'lama cannot generate',
    })
    expect(
      planRun({ role: 'change', gameId: 'x', modelId: 'no-such-model', at }, defaults, []),
    ).toEqual({
      ok: false,
      reason: 'no-route',
      message: "no-such-model isn't registered to run in the studio yet",
    })
    expect(
      planRun(
        { role: 'change', gameId: 'x', modelId: null, at },
        { ...defaults, change: null },
        [],
      ),
    ).toMatchObject({
      ok: false,
      reason: 'no-model',
    })
  })
})

describe('roleOfPrompt', () => {
  it('reads the role from the first word: change, or remove and delete', () => {
    expect(roleOfPrompt('Change the mug to blue')).toBe('change')
    expect(roleOfPrompt('  remove the bicycle')).toBe('remove')
    expect(roleOfPrompt('DELETE the sign')).toBe('remove')
    expect(roleOfPrompt('make it blue')).toBeNull()
    expect(roleOfPrompt('changed my mind')).toBeNull()
    expect(roleOfPrompt('')).toBeNull()
  })
})
