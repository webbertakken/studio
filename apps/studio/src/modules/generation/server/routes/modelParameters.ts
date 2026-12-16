/**
 * A model's parameters (models-and-profiles.md, "Parameters"):
 * GET /models/:id/parameters[?for=mine|app:<id>]: each parameter with its original default, the team's override, the
 *   caller's own (or that app's) and the current one.
 * PUT /models/:id/parameters/:key `{ value, for?, reason? }`: override that default for `for`: `mine` (the default:
 *   the caller's own, an app's when an app token calls), `team` or `app:<id>`; `value: null` clears the override.
 * Any member sets the team's, their own or an app's, and so their agent (an agent's own is its member's); an app sets
 * only its own. Every change is checked against the schema and audited, and the schema itself never changes.
 */

import { eq } from 'drizzle-orm'
import { Hono, type Context } from 'hono'
import { database as studioDatabase } from '../../../../server/db/database'
import { Codec, decodedBody } from '../../../../shared/kernel'
import { telemetry } from '../../../../shared/telemetry'
import { ModelParameters } from '../../../../shared/types/modelParameters'
import { connectedApp } from '../../../apps/server/schema'
import {
  layerOf,
  OverrideHolder,
  parametersViewOf,
  readModelParameters,
  writeParameterOverride,
} from '../modelParameterStore'
import type { GraphicsApp } from '../types'

type ParametersContext = Context<GraphicsApp>

const HOLDER_WORDS = 'mine, team or app:<id>'

const decodeOverride = Codec.object({
  value: Codec.nullable(Codec.union(Codec.number, Codec.string, Codec.boolean)),
  for: Codec.optional(Codec.string),
  reason: Codec.optional(Codec.string),
})

type Refusal = { readonly status: 400 | 403 | 404; readonly error: string }

const reject = (c: ParametersContext, refusal: Refusal, fields = {}) => {
  telemetry.degraded('models', 'model parameter refused', { ...refusal, ...fields })
  return c.json({ error: refusal.error }, refusal.status)
}

const APP_PREFIX = 'app:'

/**
 * The holder `words` name for this caller: `mine` (or nothing) their own, `team`, or `app:<id>` an app there is; an
 * app may name only itself.
 */
const holderOf = async (
  c: ParametersContext,
  words: string | undefined,
): Promise<{ ok: true; holder: OverrideHolder } | { ok: false; refusal: Refusal }> => {
  const caller = c.get('app')
  const own = OverrideHolder.ownOf(c.get('uid'), caller)
  if (words === undefined || words === 'mine') return { ok: true, holder: own }
  const appId = words.startsWith(APP_PREFIX) ? words.slice(APP_PREFIX.length) : null
  if (words !== 'team' && (appId === null || appId === '')) {
    return { ok: false, refusal: { status: 400, error: `for is ${HOLDER_WORDS}, not ${words}` } }
  }
  if (caller !== null && appId !== caller.id) {
    return {
      ok: false,
      refusal: { status: 403, error: `App ${caller.id} sets and reads only its own overrides` },
    }
  }
  if (appId === null) return { ok: true, holder: OverrideHolder.team }
  const known = await studioDatabase(c.env.STUDIO_DB)
    .select({ id: connectedApp.id })
    .from(connectedApp)
    .where(eq(connectedApp.id, appId))
    .get()
  return known === undefined
    ? { ok: false, refusal: { status: 400, error: `${appId} is no connected app` } }
    : { ok: true, holder: { kind: 'app', id: appId } }
}

export const modelParameterRoutes = new Hono<GraphicsApp>()
  .get('/models/:id/parameters', async (c) => {
    const modelId = c.req.param('id')
    const holder = await holderOf(c, c.req.query('for'))
    if (!holder.ok) return reject(c, holder.refusal, { modelId })
    if (holder.holder.kind === 'team') {
      return reject(c, { status: 400, error: `for is mine or app:<id> when reading` }, { modelId })
    }
    const own = holder.holder
    const stored = await readModelParameters(c.get('database'), modelId, own)
    if (stored === null)
      return reject(c, { status: 404, error: `${modelId} is no model` }, { modelId })
    return c.json(parametersViewOf(stored, own))
  })

  .put('/models/:id/parameters/:key', async (c) => {
    const modelId = c.req.param('id')
    const key = c.req.param('key')
    const body = await decodedBody(c.req, decodeOverride)
    if (!body.ok) return reject(c, { status: 400, error: body.reason }, { modelId, key })
    const { value, reason } = body.value
    const holding = await holderOf(c, body.value.for)
    if (!holding.ok) return reject(c, holding.refusal, { modelId, key })
    const { holder } = holding
    const database = c.get('database')
    // The view answers the caller's own layer, or the app's they set.
    const own = holder.kind === 'team' ? OverrideHolder.ownOf(c.get('uid'), c.get('app')) : holder
    const stored = await readModelParameters(database, modelId, own)
    if (stored === null)
      return reject(c, { status: 404, error: `${modelId} is no model` }, { modelId })
    const parameter = stored.schema.find((entry) => entry.key === key)
    if (parameter === undefined) {
      const keys = stored.schema.map((entry) => entry.key).join(', ') || 'none'
      const error = `${key} is no parameter of ${modelId}; it takes ${keys}`
      return reject(c, { status: 400, error }, { modelId, key })
    }
    if (value !== null) {
      const refused = ModelParameters.refusal(parameter, value)
      if (refused !== null) return reject(c, { status: 400, error: refused }, { modelId, key })
    }
    const from = layerOf(stored.layers, holder)[key] ?? null
    if (from === value) return c.json({ ...parametersViewOf(stored, own), changed: false })
    await writeParameterOverride(database, {
      modelId,
      holder,
      key,
      value,
      at: new Date().toISOString(),
    })
    const audited = OverrideHolder.audited(holder)
    await c.get('auditLog').record({
      actor: c.get('actor'),
      action: 'modelParameterDefaultChanged',
      target: `model:${modelId}`,
      detail: {
        for: audited,
        key,
        from,
        to: value,
        original: parameter.default,
        reason: reason ?? null,
      },
    })
    c.set('audited', true)
    telemetry.trace('models', 'model parameter default set', {
      modelId,
      key,
      for: audited,
      from,
      to: value,
      actor: c.get('actor').kind,
    })
    const after = await readModelParameters(database, modelId, own)
    return c.json({ ...parametersViewOf(after ?? stored, own), changed: true })
  })
