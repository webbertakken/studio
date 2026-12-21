// Rules: migrations/0019_seed_trellis2_ultrashape.sql and 0018_job_progress.sql (models-and-profiles.md, "Chained mesh
// model"; generation-queue.md, "A job's stage").
import { describe, expect, it } from 'vitest'
import { Codec, Json } from '../../shared/kernel'
import { ModelParameters, decodeParameterSchema } from '../../shared/types/modelParameters'
import { isTorchPipeline, TORCH_PIPELINE_KINDS } from '../../shared/types/worker'
import { migratedDatabase } from '../test/migratedDatabase'

const CHAIN_ROW =
  "SELECT kind, engine, vramGbEstimate, cliDefaultsJson, supportedFieldsJson, parameterSchemaJson, enabled FROM studioModels WHERE id = 'trellis2-ultrashape'"

const decodeCliDefaults = Codec.object({
  pipeline: Codec.string,
  maxVramGib: Codec.number,
  steps: Codec.number,
  cfgScale: Codec.number,
  resolution: Codec.number,
  decimationTarget: Codec.number,
  textureSize: Codec.number,
})

const chain = () => {
  const { sqlite } = migratedDatabase()
  const row = sqlite.prepare(CHAIN_ROW).get() as Record<string, unknown> | undefined
  const schema = Json.decode(String(row?.parameterSchemaJson), decodeParameterSchema)
  const cli = Json.decode(String(row?.cliDefaultsJson), decodeCliDefaults)
  if (!schema.ok || !cli.ok) throw new Error('the seeded row does not decode')
  return { row, schema: schema.value, cli: cli.value }
}

describe('the chained mesh model seed', () => {
  it('registers the chain as an enabled mesh model on the torch engine, its budget under its estimate', () => {
    const { row, cli } = chain()

    expect(row).toMatchObject({ kind: 'mesh', engine: 'torch', enabled: 1 })
    expect(isTorchPipeline(cli.pipeline) && TORCH_PIPELINE_KINDS[cli.pipeline]).toBe('mesh')
    expect(cli.pipeline).toBe('trellis2_ultrashape')
    expect(cli.maxVramGib).toBeGreaterThan(0)
    expect(cli.maxVramGib).toBeLessThanOrEqual(Number(row?.vramGbEstimate))
    expect(JSON.parse(String(row?.supportedFieldsJson))).toContain('options')
  })

  it('declares one group per stage, in the order the stages run', () => {
    const { schema } = chain()

    expect([...new Set(schema.map((parameter) => parameter.group))]).toEqual([
      'Shape',
      'Refine',
      'Texture',
    ])
  })

  it("declares the worker's model options, each default one the worker takes", () => {
    const { schema, cli } = chain()
    const defaults = Object.fromEntries(
      schema.map((parameter) => [parameter.key, parameter.default]),
    )

    expect(defaults).toEqual({
      shape_resolution: cli.resolution,
      shape_steps: cli.steps,
      shape_guidance: cli.cfgScale,
      refine: true,
      refine_steps: 50,
      refine_guidance: 5,
      refine_resolution: 1024,
      refine_latents: 32768,
      triangles: cli.decimationTarget,
      texture_size: cli.textureSize,
      texture_steps: cli.steps,
      texture_resolution: 512,
    })
    expect(ModelParameters.check(schema, defaults)).toMatchObject({ ok: true })
  })

  it('makes the Refine stage one a run can switch off', () => {
    const { schema } = chain()

    expect(schema.find((parameter) => parameter.key === 'refine')).toMatchObject({
      type: 'toggle',
      group: 'Refine',
      level: 'basic',
    })
  })

  it("keeps a job's stage and a 3D run's settings", () => {
    const { sqlite } = migratedDatabase()
    const columns = (table: string) =>
      (sqlite.prepare(`PRAGMA table_info(${table})`).all() as Array<{ name: string }>).map(
        (column) => column.name,
      )

    expect(columns('graphicsJobs')).toContain('progressJson')
    expect(columns('studioPlaygroundMeshes')).toContain('parametersJson')
  })
})
