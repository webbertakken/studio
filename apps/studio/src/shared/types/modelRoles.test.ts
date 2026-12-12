import { describe, expect, it } from 'vitest'
import type { FtdBenchModel } from './ftdBench'
import {
  eligibilityFor,
  modeOfRole,
  parseModelRole,
  parseRoleChoice,
  resolveModelRole,
  type ModelRoleDefaults,
  type ModelRoleOverride,
} from './modelRoles'

const model = (id: string, over: Partial<FtdBenchModel> = {}): FtdBenchModel => ({
  id,
  label: id,
  provider: 'Test',
  route: 'hosted',
  modes: ['removal', 'edit'],
  licence: 'terms',
  usage: 'production',
  availability: 'ready',
  priceUsd: 0.01,
  note: '',
  noiseFloor: null,
  sortOrder: 1,
  ...over,
})

const defaults: ModelRoleDefaults = { remove: 'flux2-klein-4b', change: 'flux-3', generate: null }
const overrides: ModelRoleOverride[] = [
  { gameId: 'findTheDifferences', role: 'change', modelId: 'gemini' },
]

describe('modeOfRole', () => {
  it('maps each role onto its bench mode', () => {
    expect(modeOfRole('remove')).toBe('removal')
    expect(modeOfRole('change')).toBe('edit')
    expect(modeOfRole('generate')).toBe('generate')
  })
})

describe('resolveModelRole', () => {
  it('takes the game override first', () => {
    expect(resolveModelRole('change', 'findTheDifferences', defaults, overrides)).toEqual({
      modelId: 'gemini',
      source: 'override',
    })
  })

  it('falls back on the global default for a game without an override', () => {
    expect(resolveModelRole('change', 'bonaken', defaults, overrides)).toEqual({
      modelId: 'flux-3',
      source: 'global',
    })
    expect(resolveModelRole('remove', 'findTheDifferences', defaults, overrides)).toEqual({
      modelId: 'flux2-klein-4b',
      source: 'global',
    })
  })

  it('resolves to none without an override or a default', () => {
    expect(resolveModelRole('generate', 'findTheDifferences', defaults, overrides)).toBeNull()
  })
})

describe('eligibilityFor', () => {
  it('accepts a production model that takes the role', () => {
    expect(eligibilityFor('change', model('flux-3'))).toEqual({ ok: true })
  })

  it.each([
    ['an unknown model', undefined, 'unknownModel'],
    ['a research-only model', model('fill-dev', { usage: 'research-only' }), 'researchOnly'],
    ['a model without the mode', model('lama', { modes: ['removal'] }), 'wrongMode'],
  ])('refuses %s', (_label, candidate, code) => {
    const answer = eligibilityFor('change', candidate)
    expect(answer.ok).toBe(false)
    expect(!answer.ok && answer.code).toBe(code)
  })
})

describe('parsing', () => {
  it('reads a role', () => {
    expect(parseModelRole('remove')).toBe('remove')
    expect(parseModelRole('erase')).toBeNull()
  })

  it('reads a choice: a model, or null for the global default, with an optional reason', () => {
    expect(parseRoleChoice({ modelId: 'flux-3', reason: ' picked on the bench ' })).toEqual({
      ok: true,
      value: { modelId: 'flux-3', reason: 'picked on the bench' },
    })
    expect(parseRoleChoice({ modelId: null })).toEqual({
      ok: true,
      value: { modelId: null, reason: null },
    })
  })

  it('refuses a bad model id, a long reason and a non-object', () => {
    expect(parseRoleChoice({ modelId: 'Not A Slug' }).ok).toBe(false)
    expect(parseRoleChoice({ modelId: 'flux-3', reason: 'x'.repeat(501) }).ok).toBe(false)
    expect(parseRoleChoice('flux-3').ok).toBe(false)
  })
})
