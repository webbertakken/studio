import { describe, expect, it } from 'vitest'
import {
  decodeParameterSchema,
  decodeParameterValues,
  type ModelParameter,
  ModelParameters,
  OverrideLayers,
  type ParameterSchema,
} from './modelParameters'

const guidance: ModelParameter = {
  key: 'cfg_scale',
  label: 'Guidance',
  help: 'How closely the audio follows the words.',
  level: 'advanced',
  group: 'Audio',
  type: 'number',
  default: 1,
  min: 1,
  max: 20,
  step: 0.1,
  whole: false,
}

const topK: ModelParameter = {
  key: 'sampling.music.top_k',
  label: 'Top k',
  help: 'Tokens considered at each step.',
  level: 'advanced',
  group: 'Music',
  type: 'number',
  default: 100,
  min: 1,
  max: 1000,
  step: 1,
  whole: true,
}

const sampler: ModelParameter = {
  key: 'sampler',
  label: 'Sampler',
  help: 'The audio solver.',
  level: 'advanced',
  group: 'Audio',
  type: 'choice',
  default: 'ab3',
  choices: ['ab3', 'euler', 'euler16', 'euler50'],
}

const redo: ModelParameter = {
  key: 'redo',
  label: 'Redo',
  help: 'Windows redone.',
  level: 'advanced',
  group: 'Audio',
  type: 'choice',
  default: 16,
  choices: [12, 16, 32],
}

const score: ModelParameter = {
  key: 'abc',
  label: 'Write a score first',
  help: 'To read it, or to cover the song later.',
  level: 'basic',
  group: 'Song',
  type: 'toggle',
  default: true,
}

const precision: ModelParameter = {
  key: 'flash_precision',
  label: 'Precision',
  help: 'Weights precision.',
  level: 'advanced',
  group: 'Audio',
  type: 'choice',
  default: null,
  defaultWords: 'Picked for the card',
  choices: ['BF16', '8-bit'],
}

const schema: ParameterSchema = [score, sampler, guidance, redo, topK, precision]

describe('ModelParameters.check', () => {
  it('keeps values that fit their parameters', () => {
    const checked = ModelParameters.check(schema, {
      cfg_scale: 2.5,
      sampler: 'euler50',
      redo: 32,
      abc: false,
      'sampling.music.top_k': 40,
    })
    expect(checked).toEqual({
      ok: true,
      value: {
        cfg_scale: 2.5,
        sampler: 'euler50',
        redo: 32,
        abc: false,
        'sampling.music.top_k': 40,
      },
    })
  })

  it('refuses a key the model has no parameter for, naming it', () => {
    const checked = ModelParameters.check(schema, { batch: 4 })
    expect(checked.ok).toBe(false)
    if (!checked.ok) expect(checked.violation).toContain('batch is no parameter of this model')
  })

  it.each([
    [{ cfg_scale: 0.5 }, 'Guidance (cfg_scale) is a number from 1 to 20, not 0.5'],
    [{ cfg_scale: '2' }, 'Guidance (cfg_scale) is a number from 1 to 20, not "2"'],
    [{ 'sampling.music.top_k': 2.5 }, 'Top k (sampling.music.top_k) is a whole number from 1'],
    [{ sampler: 'heun' }, 'Sampler (sampler) is one of ab3, euler, euler16, euler50, not "heun"'],
    [{ redo: '16' }, 'Redo (redo) is one of 12, 16, 32, not "16"'],
    [{ abc: 'yes' }, 'Write a score first (abc) is on or off, not "yes"'],
  ])('refuses %j', (values, message) => {
    const checked = ModelParameters.check(schema, values)
    expect(checked.ok).toBe(false)
    if (!checked.ok) expect(checked.violation).toContain(message)
  })
})

describe('ModelParameters.options', () => {
  it('nests dotted keys as the model spells them', () => {
    expect(
      ModelParameters.options({
        redo: 32,
        'sampling.music.top_k': 40,
        'sampling.music.top_p': 0.9,
        'sampling.plan.temperature': 0.8,
      }),
    ).toEqual({
      redo: 32,
      sampling: { music: { top_k: 40, top_p: 0.9 }, plan: { temperature: 0.8 } },
    })
  })

  it('is empty without values', () => {
    expect(ModelParameters.options({})).toEqual({})
  })
})

describe('ModelParameters.defaults', () => {
  const entryOf = (layers: OverrideLayers, key: string) =>
    ModelParameters.defaults(schema, layers).find((entry) => entry.parameter.key === key)

  it("keeps the model's original beside the team's and the caller's own, the own one current", () => {
    expect(entryOf({ team: { cfg_scale: 3 }, own: { cfg_scale: 5 } }, 'cfg_scale')).toEqual({
      parameter: guidance,
      original: 1,
      team: 3,
      own: 5,
      current: 5,
    })
  })

  it("takes the team's over the original when the caller has none of their own", () => {
    expect(entryOf({ team: { cfg_scale: 3 }, own: {} }, 'cfg_scale')).toMatchObject({
      team: 3,
      own: null,
      current: 3,
    })
  })

  it("takes the caller's own over the original when the team has none", () => {
    expect(entryOf({ team: {}, own: { sampler: 'euler' } }, 'sampler')).toMatchObject({
      original: 'ab3',
      team: null,
      own: 'euler',
      current: 'euler',
    })
  })

  it('keeps the original current without any override', () => {
    expect(entryOf(OverrideLayers.none, 'sampler')).toEqual({
      parameter: sampler,
      original: 'ab3',
      team: null,
      own: null,
      current: 'ab3',
    })
  })

  it('drops an override the schema no longer allows', () => {
    const defaults = ModelParameters.defaults(schema, {
      team: { cfg_scale: 50, gone: 1 },
      own: { cfg_scale: 0 },
    })
    expect(defaults.find((entry) => entry.parameter.key === 'cfg_scale')).toMatchObject({
      team: null,
      own: null,
      current: 1,
    })
    expect(defaults).toHaveLength(schema.length)
  })
})

describe('ModelParameters.overridesOf', () => {
  it("names each overridden parameter's value: the caller's own over the team's", () => {
    const defaults = ModelParameters.defaults(schema, {
      team: { cfg_scale: 3, redo: 32 },
      own: { cfg_scale: 5, sampler: 'euler' },
    })
    expect(ModelParameters.overridesOf(defaults)).toEqual({
      cfg_scale: 5,
      redo: 32,
      sampler: 'euler',
    })
  })
})

describe('ModelParameters.forTask', () => {
  it('lays the asked values over the overrides', () => {
    expect(ModelParameters.forTask({ cfg_scale: 3, redo: 32 }, { cfg_scale: 4 })).toEqual({
      cfg_scale: 4,
      redo: 32,
    })
  })
})

describe('ModelParameters.parse', () => {
  it.each([
    [guidance, '2.5', 2.5],
    [topK, '40', 40],
    [redo, '32', 32],
    [sampler, 'euler', 'euler'],
    [score, 'off', false],
    [score, 'true', true],
  ] as const)('reads %s from %s', (parameter, text, value) => {
    expect(ModelParameters.parse(parameter, text)).toEqual({ ok: true, value })
  })

  it.each([
    [guidance, 'lots'],
    [guidance, ''],
    [redo, '13'],
    [score, 'maybe'],
  ] as const)('refuses %s from %s', (parameter, text) => {
    expect(ModelParameters.parse(parameter, text).ok).toBe(false)
  })
})

describe('ModelParameters.words', () => {
  it('says a value as the composer shows it', () => {
    expect(ModelParameters.words(score, true)).toBe('on')
    expect(ModelParameters.words(score, false)).toBe('off')
    expect(ModelParameters.words(guidance, 1)).toBe('1')
    expect(ModelParameters.words(precision, null)).toBe('Picked for the card')
    expect(ModelParameters.words(guidance, null)).toBe("the model's own")
  })
})

describe('decodeParameterSchema', () => {
  it('reads a stored schema', () => {
    expect(decodeParameterSchema(JSON.parse(JSON.stringify(schema)))).toEqual({
      ok: true,
      value: schema,
    })
  })

  it('refuses a default outside its own range', () => {
    expect(decodeParameterSchema([{ ...guidance, default: 30 }]).ok).toBe(false)
  })

  it('refuses a key twice', () => {
    expect(decodeParameterSchema([guidance, guidance]).ok).toBe(false)
  })
})

describe('decodeParameterValues', () => {
  it('reads numbers, words and switches', () => {
    expect(decodeParameterValues({ a: 1, b: 'x', c: false })).toEqual({
      ok: true,
      value: { a: 1, b: 'x', c: false },
    })
    expect(decodeParameterValues({ a: [] }).ok).toBe(false)
  })
})

describe('ModelParameters.atDefault', () => {
  const [entry] = ModelParameters.defaults([guidance], { team: { cfg_scale: 3 }, own: {} })

  it('holds for an empty field and for the current default typed out', () => {
    if (entry === undefined) throw new Error('no entry')
    expect(ModelParameters.atDefault(entry, '')).toBe(true)
    expect(ModelParameters.atDefault(entry, ' 3 ')).toBe(true)
  })

  it('does not hold for another value, the original default included', () => {
    if (entry === undefined) throw new Error('no entry')
    expect(ModelParameters.atDefault(entry, '1')).toBe(false)
    expect(ModelParameters.atDefault(entry, 'lots')).toBe(false)
  })
})

describe('ModelParameters.flatten', () => {
  it('undoes options: nested keys dotted again', () => {
    const values = { redo: 32, 'sampling.music.top_k': 40, 'sampling.plan.temperature': 0.8 }
    expect(ModelParameters.flatten(ModelParameters.options(values))).toEqual(values)
  })

  it('leaves out a leaf that is no value', () => {
    expect(ModelParameters.flatten({ a: [1], b: null, c: true })).toEqual({ c: true })
  })
})
