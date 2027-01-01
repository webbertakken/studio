// The options of a picture run (information-architecture.md, Make; models-and-profiles.md, "Parameters"): the
// parameters of the model the run would use, behind an Options chip, basic ones up front and the rest one disclosure
// further. Values are kept per model, so a composer whose model follows its words keeps what was typed for each.
import { RotateCcw, SlidersHorizontal } from 'lucide-react'
import { type ReactNode, useId, useState } from 'react'
import { Chip } from '../../../design/controls'
import { useKept } from '../../../design/kept'
import { localModelOf } from '../../../shared/hosted/routes'
import { Result } from '../../../shared/kernel'
import type {
  ParameterDefault,
  ParameterValue,
  ParameterValues,
} from '../../../shared/types/modelParameters'
import type { ModelRole } from '../../../shared/types/modelRoles'
import { loadModelParameters } from '../../generation/client/generationApi'
import {
  type DefaultHolder,
  ParameterControls,
  type SetParameterDefault,
} from './parameterControls'
import { TypedParameters } from './typedParameters'
import { pictureSettings } from './words'

/** The parameters of the picture models a role runs locally, and how one's default is kept for the team. */
export type PictureParameters = {
  /** Each registry model's parameters with their defaults, by its id. */
  readonly byModel: Readonly<Record<string, ReadonlyArray<ParameterDefault>>>
  /** Keep `value` as model `registryModelId`'s default of `key` for `holder` (null clears theirs); a refusal, or null. */
  readonly setDefault: (
    registryModelId: string,
    key: string,
    value: ParameterValue | null,
    holder: DefaultHolder,
  ) => Promise<string | null>
}

/** No picture model takes parameters: the composer offers no Options. */
export const NO_PICTURE_PARAMETERS: PictureParameters = {
  byModel: {},
  setDefault: async () => null,
}

type PictureOptions = {
  /** The Options chip; null when the model takes no parameters. */
  readonly chip: ReactNode
  /** The open options; null while closed. */
  readonly panel: ReactNode
  /** The values typed for the model, as its run asks them; or why one does not fit. */
  readonly read: () => Result<ParameterValues, string>
}

const OptionsPanel = ({
  id,
  parameters,
  values,
  onValues,
  onSetDefault,
}: {
  id: string
  parameters: ReadonlyArray<ParameterDefault>
  values: TypedParameters
  onValues: (values: TypedParameters) => void
  onSetDefault: SetParameterDefault
}) => {
  const advanced = parameters.filter((entry) => entry.parameter.level === 'advanced')
  const advancedSet = TypedParameters.count(
    Object.fromEntries(
      advanced.map((entry) => [entry.parameter.key, values[entry.parameter.key] ?? '']),
    ),
  )
  const controls = (level: 'basic' | 'advanced') => (
    <ParameterControls
      parameters={parameters}
      level={level}
      values={values}
      onValues={onValues}
      onSetDefault={onSetDefault}
    />
  )
  return (
    <div className="model-options" id={id}>
      {controls('basic')}
      {advanced.length > 0 ? (
        <details className="model-settings" open={advancedSet > 0 ? true : undefined}>
          <summary className="type-label">
            {advancedSet > 0 ? `Model settings · ${advancedSet}` : 'Model settings'}
          </summary>
          <p className="quiet type-label">
            How the model runs. Each default is the model&apos;s own until the team sets another; an
            empty field keeps the default.
          </p>
          {controls('advanced')}
        </details>
      ) : null}
      {TypedParameters.count(values) > 0 ? (
        <button type="button" className="text-link" onClick={() => onValues({})}>
          <RotateCcw className="inline-icon" aria-hidden="true" />
          Back to the defaults
        </button>
      ) : null}
    </div>
  )
}

/** The options of a run of `modelId` (a bench model id; null: none), drawn from its registry model's parameters. */
export const usePictureOptions = (
  modelId: string | null,
  pictureParameters: PictureParameters,
): PictureOptions => {
  const id = useId()
  const [open, setOpen] = useState(false)
  const [valuesByModel, setValuesByModel] = useKept(pictureSettings)
  const registryModelId = localModelOf(modelId)
  const parameters =
    registryModelId === null ? [] : (pictureParameters.byModel[registryModelId] ?? [])
  const values = (registryModelId === null ? undefined : valuesByModel[registryModelId]) ?? {}
  if (registryModelId === null || parameters.length === 0)
    return { chip: null, panel: null, read: () => Result.ok({}) }
  const set = TypedParameters.count(values)
  return {
    chip: (
      <Chip
        icon={SlidersHorizontal}
        aria-expanded={open}
        aria-controls={open ? id : undefined}
        onClick={() => setOpen((was) => !was)}
      >
        {set > 0 ? `Options · ${set}` : 'Options'}
      </Chip>
    ),
    panel: open ? (
      <OptionsPanel
        id={id}
        parameters={parameters}
        values={values}
        onValues={(next) => setValuesByModel({ ...valuesByModel, [registryModelId]: next })}
        onSetDefault={(key, value, holder) =>
          pictureParameters.setDefault(registryModelId, key, value, holder)
        }
      />
    ) : null,
    read: () => TypedParameters.read(parameters, values),
  }
}

/**
 * The parameters of the models the picture roles run on the team's machines, each read once. A model whose read fails
 * (the call is reported where it is made) offers no Options, so Make still makes pictures.
 */
export const loadPictureParameters = async (
  defaults: Readonly<Record<ModelRole, string | null>>,
  load: typeof loadModelParameters = loadModelParameters,
): Promise<PictureParameters['byModel']> => {
  const models = new Set(
    Object.values(defaults).flatMap((modelId) => {
      const registryModelId = localModelOf(modelId)
      return registryModelId === null ? [] : [registryModelId]
    }),
  )
  const read = await Promise.all(
    [...models].map(async (registryModelId) => {
      const result = await load(registryModelId)
      return [registryModelId, result.ok ? result.value.parameters : []] as const
    }),
  )
  return Object.fromEntries(read.filter(([, parameters]) => parameters.length > 0))
}
