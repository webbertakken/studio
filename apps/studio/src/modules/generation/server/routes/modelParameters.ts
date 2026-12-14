/**
 * A model's parameters (models-and-profiles.md, "Parameters"):
 * GET /models/:id/parameters: each parameter with its original default, the override and the current one
 * PUT /models/:id/parameters/:key `{ value, reason? }`: override that default; `value: null` clears the override.
 * Any member sets one, and so their agent (an agent is never the owner); every change is checked against the schema
 * and audited, and the schema itself never changes.
 */

import { Hono, type Context } from 'hono'
import { Codec, decodedBody } from '../../../../shared/kernel'
import { telemetry } from '../../../../shared/telemetry'
import { ModelParameters } from '../../../../shared/types/modelParameters'
import {
  parametersViewOf,
  readModelParameters,
  writeParameterOverrides,
} from '../modelParameterStore'
import type { GraphicsApp } from '../types'

type ParametersContext = Context<GraphicsApp>

const decodeOverride = Codec.object({
  value: Codec.nullable(Codec.union(Codec.number, Codec.string, Codec.boolean)),
  reason: Codec.optional(Codec.string),
})

const reject = (c: ParametersContext, status: 400 | 404, error: string, fields = {}) => {
  telemetry.degraded('models', 'model parameter refused', { status, error, ...fields })
  return c.json({ error }, status)
}

export const modelParameterRoutes = new Hono<GraphicsApp>()
  .get('/models/:id/parameters', async (c) => {
    const modelId = c.req.param('id')
    const stored = await readModelParameters(c.get('database'), modelId)
    if (stored === null) return reject(c, 404, `${modelId} is no model`, { modelId })
    return c.json(parametersViewOf(stored))
  })

  .put('/models/:id/parameters/:key', async (c) => {
    const modelId = c.req.param('id')
    const key = c.req.param('key')
    const body = await decodedBody(c.req, decodeOverride)
    if (!body.ok) return reject(c, 400, body.reason, { modelId, key })
    const database = c.get('database')
    const stored = await readModelParameters(database, modelId)
    if (stored === null) return reject(c, 404, `${modelId} is no model`, { modelId })
    const parameter = stored.schema.find((entry) => entry.key === key)
    if (parameter === undefined) {
      const keys = stored.schema.map((entry) => entry.key).join(', ') || 'none'
      return reject(c, 400, `${key} is no parameter of ${modelId}; it takes ${keys}`, {
        modelId,
        key,
      })
    }
    const { value, reason } = body.value
    if (value !== null) {
      const refused = ModelParameters.refusal(parameter, value)
      if (refused !== null) return reject(c, 400, refused, { modelId, key })
    }
    const from = stored.overrides[key] ?? null
    if (from === value) return c.json({ ...parametersViewOf(stored), changed: false })
    const { [key]: _cleared, ...kept } = stored.overrides
    const overrides = value === null ? kept : { ...kept, [key]: value }
    await writeParameterOverrides(database, modelId, overrides, new Date().toISOString())
    await c.get('auditLog').record({
      actor: c.get('actor'),
      action: 'modelParameterDefaultChanged',
      target: `model:${modelId}`,
      detail: { key, from, to: value, original: parameter.default, reason: reason ?? null },
    })
    c.set('audited', true)
    telemetry.trace('models', 'model parameter default set', {
      modelId,
      key,
      from,
      to: value,
      actor: c.get('actor').kind,
    })
    return c.json({ ...parametersViewOf({ ...stored, overrides }), changed: true })
  })
