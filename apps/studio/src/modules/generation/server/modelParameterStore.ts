/**
 * A model's parameters as the registry keeps them (models-and-profiles.md, "Parameters"): the schema with its original
 * defaults, and the owner's overrides apart from it. A stored text that does not read is reported and read as none,
 * so a model still runs on its own defaults.
 */
import { eq, sql } from 'drizzle-orm'
import type { GraphicsDatabase } from '../../../server/db/graphicsClient'
import { studioModels } from '../../../server/db/graphicsSchema'
import { jsonOrNull } from '../../../shared/jsonText'
import { telemetry } from '../../../shared/telemetry'
import {
  decodeParameterSchema,
  decodeParameterValues,
  ModelParameters,
  type ModelParametersView,
  type ParameterSchema,
  type ParameterValue,
  type ParameterValues,
} from '../../../shared/types/modelParameters'

export type StoredParameters = {
  readonly modelId: string
  readonly schema: ParameterSchema
  readonly overrides: ParameterValues
}

/** The columns a stored model's parameters are read from. */
export type ParameterColumns = {
  readonly id: string
  readonly parameterSchemaJson: string
  readonly parameterOverridesJson: string
}

/** A stored model's parameters; a column that does not read is reported and read as none. */
export const storedParametersOf = (row: ParameterColumns): StoredParameters => {
  const schema = jsonOrNull(row.parameterSchemaJson, decodeParameterSchema)
  const overrides = jsonOrNull(row.parameterOverridesJson, decodeParameterValues)
  if (schema === null || overrides === null) {
    telemetry.degraded('models', 'model parameters unreadable; read as none', {
      modelId: row.id,
      schema: schema !== null,
      overrides: overrides !== null,
    })
  }
  return { modelId: row.id, schema: schema ?? [], overrides: overrides ?? {} }
}

/** The view the studio answers: every parameter with its original default, override and current one. */
export const parametersViewOf = (stored: StoredParameters): ModelParametersView => ({
  modelId: stored.modelId,
  parameters: ModelParameters.defaults(stored.schema, stored.overrides),
})

/** The parameters of model `id`, or null when there is no such model. */
export async function readModelParameters(
  database: GraphicsDatabase,
  id: string,
): Promise<StoredParameters | null> {
  const row = await database
    .select({
      id: studioModels.id,
      parameterSchemaJson: studioModels.parameterSchemaJson,
      parameterOverridesJson: studioModels.parameterOverridesJson,
    })
    .from(studioModels)
    .where(eq(studioModels.id, id))
    .get()
  return row === undefined ? null : storedParametersOf(row)
}

/**
 * Keep `value` as model `id`'s override of parameter `key`, or (null) clear it; its schema and its other overrides stay
 * as they are. One statement, so two overrides set at once both hold. Answers the overrides it left.
 */
export async function writeParameterOverride(
  database: GraphicsDatabase,
  id: string,
  key: string,
  value: ParameterValue | null,
  at: string,
): Promise<ParameterValues> {
  const path = `$."${key}"`
  const overrides =
    value === null
      ? sql`json_remove(${studioModels.parameterOverridesJson}, ${path})`
      : sql`json_set(${studioModels.parameterOverridesJson}, ${path}, json(${JSON.stringify(value)}))`
  const row = await database
    .update(studioModels)
    .set({ parameterOverridesJson: overrides, updatedAt: at })
    .where(eq(studioModels.id, id))
    .returning({
      id: studioModels.id,
      parameterOverridesJson: studioModels.parameterOverridesJson,
      parameterSchemaJson: studioModels.parameterSchemaJson,
    })
    .get()
  return row === undefined ? {} : storedParametersOf(row).overrides
}
