// A model's parameters as a composer types them (models-and-profiles.md, "Parameters"): text by key, empty for the
// default, read for the model's schema only when a run is asked.
import { Result } from '../../../shared/kernel'
import {
  ModelParameters,
  type ParameterDefault,
  type ParameterValue,
  type ParameterValues,
} from '../../../shared/types/modelParameters'

/** Values as typed, by key: empty or absent is the default; a switch is `on` or `off`. */
export type TypedParameters = Readonly<Record<string, string>>

/** The values typed, the empty ones left out. */
const typedSet = (values: TypedParameters): Array<[string, string]> =>
  Object.entries(values).filter(([, text]) => text.trim() !== '')

export const TypedParameters = {
  /** How many values are typed; an empty one is left to its default. */
  count: (values: TypedParameters): number => typedSet(values).length,
  /** The typed values read for a model's `parameters`, each as it takes it; or why one cannot be. */
  read: (
    parameters: ReadonlyArray<ParameterDefault>,
    values: TypedParameters,
  ): Result<ParameterValues, string> => {
    const read: Record<string, ParameterValue> = {}
    for (const [key, text] of typedSet(values)) {
      const entry = parameters.find((candidate) => candidate.parameter.key === key)
      if (entry === undefined)
        return Result.fail(`This model has no ${key}; send the options back to their defaults.`)
      const parsed = ModelParameters.parse(entry.parameter, text)
      if (!parsed.ok) return Result.fail(`${parsed.violation}; leave it empty for the default.`)
      read[key] = parsed.value
    }
    return Result.ok(read)
  },
} as const
