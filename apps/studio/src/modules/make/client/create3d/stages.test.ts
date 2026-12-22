import { describe, expect, it } from 'vitest'
import { ModelParameters } from '../../../../shared/types/modelParameters'
import { CHAIN_PARAMETERS, CHAIN_SCHEMA } from '../../../../test/chainParameters'
import { Stages } from './stages'

const stages = Stages.of(CHAIN_PARAMETERS)
const [shape, refine, texture] = stages
const at = '2026-12-21T12:00:00.000Z'

describe('Stages', () => {
  it("reads a model's stages from its parameter groups, in the schema's order", () => {
    expect(stages.map((stage) => [stage.name, stage.key])).toEqual([
      ['Shape', 'shape'],
      ['Refine', 'refine'],
      ['Texture', 'texture'],
    ])
  })

  it('finds no stages in a model that declares no parameters', () => {
    expect(Stages.of([])).toEqual([])
  })

  it("takes the toggle named as its group for the stage's switch, and leaves it out of the settings", () => {
    expect(refine!.switch?.parameter.key).toBe('refine')
    expect(refine!.settings.map((entry) => entry.parameter.key)).toEqual([
      'refine_steps',
      'refine_guidance',
    ])
    expect(shape!.switch).toBeNull()
    expect(texture!.switch).toBeNull()
  })

  it('runs a stage unless its switch is typed off, or is off by default', () => {
    const offByDefault = Stages.of(
      ModelParameters.defaults(CHAIN_SCHEMA, { team: { refine: false }, own: {} }),
    )[1]!

    expect(Stages.isOn(refine!, {})).toBe(true)
    expect(Stages.isOn(refine!, { refine: 'off' })).toBe(false)
    expect(Stages.isOn(shape!, { refine: 'off' })).toBe(true)
    expect(Stages.isOn(offByDefault, {})).toBe(false)
    expect(Stages.isOn(offByDefault, { refine: 'on' })).toBe(true)
  })

  it("says each stage's first basic setting on its chip, as typed, and off for a stage switched off", () => {
    expect(stages.map((stage) => Stages.summary(stage, {}))).toEqual([
      'resolution 512',
      'steps 50',
      'triangles 40,000',
    ])
    expect(Stages.summary(texture!, { triangles: '120000' })).toBe('triangles 120,000')
    expect(Stages.summary(refine!, { refine: 'off', refine_steps: '20' })).toBe('off')
  })

  it('keeps the default on the chip while what is typed cannot be read', () => {
    expect(Stages.summary(texture!, { triangles: 'many' })).toBe('triangles 40,000')
  })

  it('counts the settings of a stage typed away from their defaults', () => {
    expect(Stages.changed(texture!, {})).toBe(0)
    expect(Stages.changed(texture!, { triangles: '40000' })).toBe(0)
    expect(Stages.changed(texture!, { triangles: '80000', texture_size: '2048' })).toBe(2)
    expect(Stages.changed(refine!, { refine: 'off' })).toBe(0)
  })

  it('asks what is typed, and of a stage switched off only that it is off', () => {
    expect(Stages.asked(stages, { triangles: '80000', refine_steps: '20' })).toEqual({
      triangles: '80000',
      refine_steps: '20',
    })
    expect(Stages.asked(stages, { triangles: '80000', refine: 'off', refine_steps: '20' })).toEqual(
      { triangles: '80000', refine: 'off' },
    )
  })

  it('says off out loud for a stage that is off by default, so the run does not follow a later default', () => {
    const offByDefault = Stages.of(
      ModelParameters.defaults(CHAIN_SCHEMA, { team: {}, own: { refine: false } }),
    )

    expect(Stages.asked(offByDefault, {})).toEqual({ refine: 'off' })
  })

  it("types a run's settings back into the composer, leaving those at their defaults empty", () => {
    expect(
      Stages.typedFrom(CHAIN_PARAMETERS, {
        refine: false,
        triangles: 80000,
        texture_size: 1024,
        gone_since: 3,
      }),
    ).toEqual({ refine: 'off', triangles: '80000' })
  })

  it('marks the stages of a run in flight around the one its worker names', () => {
    const progress = { stage: 'refine', step: 2, steps: 3, at }

    expect(Stages.states(stages, {}, progress)).toEqual([
      { name: 'Shape', state: 'done' },
      { name: 'Refine', state: 'running' },
      { name: 'Texture', state: 'waiting' },
    ])
  })

  it('waits at every stage until the worker names one', () => {
    expect(Stages.states(stages, {}, null).map((stage) => stage.state)).toEqual([
      'waiting',
      'waiting',
      'waiting',
    ])
  })

  it('leaves a stage out of a run that was made without it', () => {
    const progress = { stage: 'texture', step: 2, steps: 2, at }

    expect(Stages.states(stages, { refine: false }, progress)).toEqual([
      { name: 'Shape', state: 'done' },
      { name: 'Texture', state: 'running' },
    ])
  })

  it("shows the one stage the worker names when its count is not the model's", () => {
    const progress = { stage: 'bake', step: 4, steps: 5, at }

    expect(Stages.states(stages, {}, progress)).toEqual([
      { name: 'bake, 4 of 5', state: 'running' },
    ])
  })

  it('shows no stages for a model that has none', () => {
    expect(Stages.states([], {}, null)).toEqual([])
  })

  it("says which settings of a run differ from the model's own", () => {
    expect(Stages.madeWith(CHAIN_PARAMETERS, { refine: false, triangles: 80000 })).toEqual([
      'Refine off',
      'Triangles 80,000',
    ])
    expect(Stages.madeWith(CHAIN_PARAMETERS, { triangles: 40000 })).toEqual([])
  })
})
