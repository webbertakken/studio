/**
 * A model's parameters as the registry keeps them (models-and-profiles.md, "Parameters"): the schema with its original
 * defaults, and the overrides apart from it, in layers: the team's, each member's own and each connected app's own
 * (migration 0016). A caller reads the team's and their own; a stored text that does not read is reported and read as
 * none, so a model still runs on its own defaults.
 */
import { and, eq, inArray, or } from 'drizzle-orm'
import type { GraphicsDatabase } from '../../../server/db/graphicsClient'
import { modelParameterOverrides, studioModels } from '../../../server/db/graphicsSchema'
import { jsonOrNull } from '../../../shared/jsonText'
import { Codec } from '../../../shared/kernel'
import { telemetry } from '../../../shared/telemetry'
import {
  decodeParameterSchema,
  ModelParameters,
  type ModelParametersView,
  OverrideLayers,
  type OwnOverrides,
  type ParameterSchema,
  type ParameterValue,
  type ParameterValues,
} from '../../../shared/types/modelParameters'

/** Whose override a row is: the team's, a member's own (their agents set it too), or a connected app's own. */
export type OverrideHolder =
  | { readonly kind: 'team' }
  | { readonly kind: 'member'; readonly id: string }
  | { readonly kind: 'app'; readonly id: string }

/** The holder whose own overrides a caller takes: a member's, or the app's when an app token calls. */
export type OwnHolder = Exclude<OverrideHolder, { kind: 'team' }>

export const OverrideHolder = {
  team: { kind: 'team' } as OverrideHolder,
  /** The caller's own holder: the app's when an app token called, else the member's (an agent's is its member's). */
  ownOf: (uid: string, app: { readonly id: string } | null): OwnHolder =>
    app === null ? { kind: 'member', id: uid } : { kind: 'app', id: app.id },
  /** How a view names an own holder: `mine` for a member, `app:<id>` for an app. */
  said: (own: OwnHolder): OwnOverrides => (own.kind === 'app' ? `app:${own.id}` : 'mine'),
  /** The audit log's words for a holder: `team`, `member:<id>` or `app:<id>`. */
  audited: (holder: OverrideHolder): string =>
    holder.kind === 'team' ? 'team' : `${holder.kind}:${holder.id}`,
} as const

export type StoredParameters = {
  readonly modelId: string
  readonly schema: ParameterSchema
  readonly layers: OverrideLayers
}

/** A stored schema; one that does not read is reported and read as none. */
export const parameterSchemaOf = (
  modelId: string,
  parameterSchemaJson: string,
): ParameterSchema => {
  const schema = jsonOrNull(parameterSchemaJson, decodeParameterSchema)
  if (schema === null) {
    telemetry.degraded('models', 'model parameter schema unreadable; read as none', { modelId })
  }
  return schema ?? []
}

const decodeParameterValue = Codec.union(Codec.number, Codec.string, Codec.boolean)

type OverrideRow = {
  readonly modelId: string
  readonly holderKind: OverrideHolder['kind']
  readonly key: string
  readonly valueJson: string
}

const valueOf = (row: OverrideRow): ParameterValue | null => {
  const value = jsonOrNull(row.valueJson, decodeParameterValue)
  if (value === null) {
    telemetry.degraded('models', 'model parameter override unreadable; read as none', {
      modelId: row.modelId,
      holder: row.holderKind,
      key: row.key,
    })
  }
  return value
}

/** The team's overrides and `own`'s of each model in `modelIds`, by model; a model without any has none. */
export async function readOverrideLayers(
  database: GraphicsDatabase,
  modelIds: ReadonlyArray<string>,
  own: OwnHolder,
): Promise<ReadonlyMap<string, OverrideLayers>> {
  const layers = new Map<
    string,
    { team: Record<string, ParameterValue>; own: Record<string, ParameterValue> }
  >()
  if (modelIds.length === 0) return layers
  const rows = await database
    .select({
      modelId: modelParameterOverrides.modelId,
      holderKind: modelParameterOverrides.holderKind,
      key: modelParameterOverrides.key,
      valueJson: modelParameterOverrides.valueJson,
    })
    .from(modelParameterOverrides)
    .where(
      and(
        inArray(modelParameterOverrides.modelId, [...new Set(modelIds)]),
        or(
          eq(modelParameterOverrides.holderKind, 'team'),
          and(
            eq(modelParameterOverrides.holderKind, own.kind),
            eq(modelParameterOverrides.holderId, own.id),
          ),
        ),
      ),
    )
    .all()
  for (const row of rows) {
    const value = valueOf(row)
    if (value === null) continue
    const model = layers.get(row.modelId) ?? { team: {}, own: {} }
    model[row.holderKind === 'team' ? 'team' : 'own'][row.key] = value
    layers.set(row.modelId, model)
  }
  return layers
}

/**
 * The overrides a job of each model in `modelIds` is made with, by model: `own`'s over the team's, each one its
 * model's schema still allows. A model without any, or none, has none.
 */
export async function readJobOverrides(
  database: GraphicsDatabase,
  modelIds: ReadonlyArray<string>,
  own: OwnHolder,
): Promise<ReadonlyMap<string, ParameterValues>> {
  const unique = [...new Set(modelIds)]
  if (unique.length === 0) return new Map()
  const [rows, layers] = await Promise.all([
    database
      .select({ id: studioModels.id, parameterSchemaJson: studioModels.parameterSchemaJson })
      .from(studioModels)
      .where(inArray(studioModels.id, unique))
      .all(),
    readOverrideLayers(database, unique, own),
  ])
  return new Map(
    rows.map((row) => [
      row.id,
      ModelParameters.overridesOf(
        ModelParameters.defaults(
          parameterSchemaOf(row.id, row.parameterSchemaJson),
          layers.get(row.id) ?? OverrideLayers.none,
        ),
      ),
    ]),
  )
}

/** The parameters of model `id` with the team's overrides and `own`'s, or null when there is no such model. */
export async function readModelParameters(
  database: GraphicsDatabase,
  id: string,
  own: OwnHolder,
): Promise<StoredParameters | null> {
  const [row, layers] = await Promise.all([
    database
      .select({ id: studioModels.id, parameterSchemaJson: studioModels.parameterSchemaJson })
      .from(studioModels)
      .where(eq(studioModels.id, id))
      .get(),
    readOverrideLayers(database, [id], own),
  ])
  if (row === undefined) return null
  return {
    modelId: row.id,
    schema: parameterSchemaOf(row.id, row.parameterSchemaJson),
    layers: layers.get(id) ?? OverrideLayers.none,
  }
}

/** The view the studio answers: every parameter with its original default, the team's, `own`'s and current one. */
export const parametersViewOf = (
  stored: StoredParameters,
  own: OwnHolder,
): ModelParametersView => ({
  modelId: stored.modelId,
  own: OverrideHolder.said(own),
  parameters: ModelParameters.defaults(stored.schema, stored.layers),
})

/** `holder`'s layer of `layers`: the team's, or the own one. */
export const layerOf = (layers: OverrideLayers, holder: OverrideHolder) =>
  holder.kind === 'team' ? layers.team : layers.own

/**
 * Keep `value` as `holder`'s override of model `modelId`'s parameter `key`, or (null) clear it; every other override
 * stays as it is. One statement, so two overrides set at once both hold.
 */
export async function writeParameterOverride(
  database: GraphicsDatabase,
  change: {
    readonly modelId: string
    readonly holder: OverrideHolder
    readonly key: string
    readonly value: ParameterValue | null
    readonly at: string
  },
): Promise<void> {
  const holderId = change.holder.kind === 'team' ? '' : change.holder.id
  const row = {
    modelId: change.modelId,
    holderKind: change.holder.kind,
    holderId,
    key: change.key,
  }
  if (change.value === null) {
    await database
      .delete(modelParameterOverrides)
      .where(
        and(
          eq(modelParameterOverrides.modelId, row.modelId),
          eq(modelParameterOverrides.holderKind, row.holderKind),
          eq(modelParameterOverrides.holderId, row.holderId),
          eq(modelParameterOverrides.key, row.key),
        ),
      )
      .run()
    return
  }
  const valueJson = JSON.stringify(change.value)
  await database
    .insert(modelParameterOverrides)
    .values({ ...row, valueJson, updatedAt: change.at })
    .onConflictDoUpdate({
      target: [
        modelParameterOverrides.modelId,
        modelParameterOverrides.holderKind,
        modelParameterOverrides.holderId,
        modelParameterOverrides.key,
      ],
      set: { valueJson, updatedAt: change.at },
    })
    .run()
}
