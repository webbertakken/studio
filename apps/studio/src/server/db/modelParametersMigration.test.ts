// Rules: migrations/0014_model_parameters.sql (every model's parameters decode; ACE Music's ranges and defaults are its
// service's, `acemusic.options.validate_options`; no override is set).
import { describe, expect, it } from 'vitest'
import {
  decodeParameterSchema,
  type ModelParameter,
  type ParameterSchema,
} from '../../shared/types/modelParameters'
import { migratedDatabase } from '../test/migratedDatabase'

type Row = { id: string; parameterSchemaJson: string }

const rows = (): Row[] =>
  migratedDatabase()
    .sqlite.prepare('SELECT id, parameterSchemaJson FROM studioModels')
    .all() as Row[]

const schemaOf = (id: string): ParameterSchema => {
  const row = rows().find((entry) => entry.id === id)
  const decoded = decodeParameterSchema(JSON.parse(row?.parameterSchemaJson ?? 'null'))
  if (!decoded.ok) throw new Error(decoded.violation.message)
  return decoded.value
}

const parameterOf = (schema: ParameterSchema, key: string): ModelParameter => {
  const parameter = schema.find((entry) => entry.key === key)
  if (parameter === undefined) throw new Error(`no ${key}`)
  return parameter
}

describe('the model parameters migration', () => {
  it('gives every model a schema that decodes and no override', () => {
    for (const row of rows()) {
      expect({
        id: row.id,
        decodes: decodeParameterSchema(JSON.parse(row.parameterSchemaJson)).ok,
      }).toEqual({
        id: row.id,
        decodes: true,
      })
    }
    expect(migratedDatabase().sqlite.prepare('SELECT * FROM modelParameterOverride').all()).toEqual(
      [],
    )
  })

  it("takes ACE Music's guidance range from its service: 1 to 20, default 1", () => {
    expect(parameterOf(schemaOf('ace-music-v1-flash'), 'cfg_scale')).toMatchObject({
      type: 'number',
      default: 1,
      min: 1,
      max: 20,
    })
  })

  it("takes ACE Music's sampling ranges from its service", () => {
    const schema = schemaOf('ace-music-v1-flash')
    for (const stage of ['plan', 'abc', 'music']) {
      expect(parameterOf(schema, `sampling.${stage}.penalty`)).toMatchObject({ min: 1, max: 2 })
      expect(parameterOf(schema, `sampling.${stage}.temperature`)).toMatchObject({
        min: 0.05,
        max: 2,
      })
      expect(parameterOf(schema, `sampling.${stage}.top_k`)).toMatchObject({ min: 1, max: 1000 })
      expect(parameterOf(schema, `sampling.${stage}.top_p`)).toMatchObject({ min: 0.01, max: 1 })
      expect(parameterOf(schema, `sampling.${stage}.window`)).toMatchObject({ min: 0, max: 100 })
    }
    expect(parameterOf(schema, 'sampling.music.penalty').default).toBe(1.2)
  })

  it('offers every option the service takes beyond the typed fields', () => {
    const schema = schemaOf('ace-music-v1-flash')
    expect(parameterOf(schema, 'sampler')).toMatchObject({
      choices: ['ab3', 'euler', 'euler16', 'euler50'],
      default: 'ab3',
    })
    expect(parameterOf(schema, 'redo')).toMatchObject({ choices: [12, 16, 32], default: 16 })
    expect(parameterOf(schema, 'score_batch')).toMatchObject({ choices: [4, 8], default: 4 })
    expect(parameterOf(schema, 'abc')).toMatchObject({
      type: 'toggle',
      default: true,
      level: 'basic',
    })
    expect(parameterOf(schema, 'flash_precision')).toMatchObject({ default: null })
    expect(schema.map((entry) => entry.key)).not.toContain('concurrency')
    expect(schema.map((entry) => entry.key)).not.toContain('music')
  })
})

type ImageRow = {
  id: string
  cliDefaultsJson: string
  parameterSchemaJson: string
  exposedFieldsJson: string
}

const imageRows = (): ImageRow[] =>
  migratedDatabase()
    .sqlite.prepare(
      "SELECT id, cliDefaultsJson, parameterSchemaJson, exposedFieldsJson FROM studioModels WHERE engine = 'sd-cpp' AND kind = 'image'",
    )
    .all() as ImageRow[]

describe('the image model parameters migration', () => {
  it('gives every sd-cpp picture model its own steps, guidance and sampler as defaults', () => {
    expect(imageRows().length).toBeGreaterThan(0)
    for (const row of imageRows()) {
      const schema = schemaOf(row.id)
      const cli = JSON.parse(row.cliDefaultsJson) as Record<string, unknown>
      expect({
        id: row.id,
        steps: parameterOf(schema, 'steps').default,
        guidance: parameterOf(schema, 'cfg_scale').default,
        sampler: parameterOf(schema, 'sampling_method').default,
        options: (JSON.parse(row.exposedFieldsJson) as string[]).includes('options'),
      }).toEqual({
        id: row.id,
        steps: cli['steps'],
        guidance: cli['cfgScale'],
        sampler: cli['samplingMethod'] ?? null,
        options: true,
      })
    }
  })

  it('offers only keys the worker maps to sd-cli flags', () => {
    const takes = [
      'steps',
      'cfg_scale',
      'sampling_method',
      'scheduler',
      'eta',
      'clip_skip',
      'rng',
      'img_cfg_scale',
      'slg_scale',
      'skip_layer_start',
      'skip_layer_end',
      'guidance',
    ]
    for (const row of imageRows()) {
      for (const parameter of schemaOf(row.id)) expect(takes).toContain(parameter.key)
    }
  })

  it('gives distilled guidance to the Flux models only', () => {
    for (const row of imageRows()) {
      const keys = schemaOf(row.id).map((parameter) => parameter.key)
      expect({ id: row.id, guidance: keys.includes('guidance') }).toEqual({
        id: row.id,
        guidance: row.id.startsWith('flux'),
      })
    }
  })
})
