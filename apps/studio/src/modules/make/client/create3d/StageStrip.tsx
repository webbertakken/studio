// The stages of the Create workflow in the composer (information-architecture.md, Make: 3D): a numbered strip of
// chips, each saying its main setting and disclosing the stage's settings; a stage that can be left out has its
// switch on the strip.
import { RotateCcw } from 'lucide-react'
import { Chip } from '../../../../design/controls'
import { ParameterControls, type SetParameterDefault } from '../parameterControls'
import type { TypedParameters } from '../typedParameters'
import { type Stage, Stages } from './stages'

const typedIn = (stage: Stage, values: TypedParameters, level?: 'advanced'): number =>
  stage.settings.filter(
    (entry) =>
      (level === undefined || entry.parameter.level === level) &&
      (values[entry.parameter.key] ?? '').trim() !== '',
  ).length

/** `values` without what is typed for `stage`. */
const withoutStage = (stage: Stage, values: TypedParameters): TypedParameters =>
  Object.fromEntries(
    Object.entries(values).filter(
      ([key]) => !stage.settings.some((entry) => entry.parameter.key === key),
    ),
  )

/** One stage's settings: the basic ones up front, the advanced ones one disclosure further. */
export const StagePanel = ({
  id,
  stage,
  values,
  onValues,
  onSetDefault,
}: {
  id: string
  stage: Stage
  values: TypedParameters
  onValues: (values: TypedParameters) => void
  onSetDefault: SetParameterDefault
}) => {
  const hasAdvanced = stage.settings.some((entry) => entry.parameter.level === 'advanced')
  const advancedTyped = typedIn(stage, values, 'advanced')
  const controls = (level: 'basic' | 'advanced') => (
    <ParameterControls
      parameters={stage.settings}
      level={level}
      values={values}
      onValues={onValues}
      onSetDefault={onSetDefault}
    />
  )
  return (
    <section className="model-options create-panel" id={id} aria-label={`${stage.name} settings`}>
      {controls('basic')}
      {hasAdvanced ? (
        <details className="model-settings" open={advancedTyped > 0 ? true : undefined}>
          <summary className="type-label">
            {advancedTyped > 0 ? `More settings · ${advancedTyped}` : 'More settings'}
          </summary>
          {controls('advanced')}
        </details>
      ) : null}
      {typedIn(stage, values) > 0 ? (
        <button
          type="button"
          className="text-link"
          onClick={() => onValues(withoutStage(stage, values))}
        >
          <RotateCcw className="inline-icon" aria-hidden="true" />
          Back to the defaults
        </button>
      ) : null}
    </section>
  )
}

const StageStep = ({
  stage,
  number,
  values,
  open,
  panelId,
  onToggle,
  onValues,
}: {
  stage: Stage
  number: number
  values: TypedParameters
  open: boolean
  panelId: string
  onToggle: () => void
  onValues: (values: TypedParameters) => void
}) => {
  const on = Stages.isOn(stage, values)
  const summary = Stages.summary(stage, values)
  const changed = Stages.changed(stage, values)
  const toggle = stage.switch
  return (
    <li className="create-step">
      <span className="create-step-number type-label" aria-hidden="true">
        {number}
      </span>
      <Chip
        disabled={!on}
        aria-expanded={open}
        aria-controls={open ? panelId : undefined}
        onClick={onToggle}
      >
        <span className="create-step-name">{stage.name}</span>
        {summary === '' ? null : <span className="create-step-summary"> {summary}</span>}
        {on && changed > 0 ? <span className="create-step-summary">{` +${changed}`}</span> : null}
      </Chip>
      {toggle ? (
        <input
          type="checkbox"
          role="switch"
          className="parameter-switch"
          aria-label={`${stage.name} stage`}
          title={toggle.parameter.help}
          aria-checked={on}
          checked={on}
          onChange={(event) =>
            onValues({ ...values, [toggle.parameter.key]: event.target.checked ? 'on' : 'off' })
          }
        />
      ) : null}
    </li>
  )
}

/** The strip: every stage in order; `openKey` names the stage whose settings are disclosed. */
export const StageStrip = ({
  stages,
  values,
  openKey,
  panelId,
  onOpen,
  onValues,
}: {
  stages: ReadonlyArray<Stage>
  values: TypedParameters
  openKey: string | undefined
  panelId: string
  /** Disclose a stage's settings, or (undefined) close them. */
  onOpen: (key: string | undefined) => void
  onValues: (values: TypedParameters) => void
}) => (
  <ol className="create-strip" aria-label="Stages">
    {stages.map((stage, index) => (
      <StageStep
        key={stage.key}
        stage={stage}
        number={index + 1}
        values={values}
        open={openKey === stage.key}
        panelId={panelId}
        onToggle={() => onOpen(openKey === stage.key ? undefined : stage.key)}
        onValues={onValues}
      />
    ))}
  </ol>
)
