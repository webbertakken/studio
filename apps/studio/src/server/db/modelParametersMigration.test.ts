// Rules: migrations/0014_model_parameters.sql (every model's parameters decode; ACE Music's ranges and defaults are its
// service's, `acemusic.options.validate_options`; no override is set).
import { describe, expect, it } from 'vitest'
import {
  decodeParameterSchema,
  type ModelParameter,
  type ParameterSchema,
} from '../../shared/types/modelParameters'
import { migratedDatabase } from '../test/migratedDatabase'

type Row = { id: string; parameterSchemaJson: string; parameterOverridesJson: string }

const rows = (): Row[] =>
  migratedDatabase()
    .sqlite.prepare('SELECT id, parameterSchemaJson, parameterOverridesJson FROM studioModels')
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
        overrides: row.parameterOverridesJson,
      }).toEqual({ id: row.id, decodes: true, overrides: '{}' })
    }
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
