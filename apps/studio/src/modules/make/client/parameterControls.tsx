// A model's parameters as controls (models-and-profiles.md, "Parameters"): drawn from its schema, one level at a
// time (basic up front, advanced behind Options), each marked while it is at its default and saying that default: the
// member's own override over the team's over the model's original, each made or reset from the control itself.
import { RotateCcw } from 'lucide-react'
import { useId, useState } from 'react'
import {
  ModelParameters,
  type ParameterDefault,
  type ParameterLevel,
  type ParameterValue,
} from '../../../shared/types/modelParameters'
import type { TypedParameters } from './typedParameters'

/** Whose default a control keeps: the member's own, or the team's. */
export type DefaultHolder = 'mine' | 'team'

/** Keep `value` as the parameter's default for `holder`, or (null) clear theirs; a refusal, or null. */
export type SetParameterDefault = (
  key: string,
  value: ParameterValue | null,
  holder: DefaultHolder,
) => Promise<string | null>

/** The default as a control shows it: short, `Auto` where the model decides. */
const shortWords = (entry: ParameterDefault): string =>
  entry.current === null ? 'Auto' : ModelParameters.words(entry.parameter, entry.current)

const defaultLine = (entry: ParameterDefault): string => {
  const { parameter, original, team, own, current } = entry
  const said = (value: ParameterValue | null) => ModelParameters.words(parameter, value)
  if (current === null) return `Default: ${said(null)}`
  if (own !== null) {
    return team === null
      ? `Default ${said(own)}, yours; the model's is ${said(original)}`
      : `Default ${said(own)}, yours; the team's is ${said(team)}, the model's ${said(original)}`
  }
  return team === null
    ? `Default ${said(current)}`
    : `Default ${said(team)}, the team's; the model's is ${said(original)}`
}

const Control = ({
  entry,
  id,
  helpId,
  text,
  onText,
}: {
  entry: ParameterDefault
  id: string
  helpId: string
  text: string
  onText: (text: string) => void
}) => {
  const { parameter, current } = entry
  if (parameter.type === 'number')
    return (
      <input
        id={id}
        className="field song-number"
        type="number"
        inputMode="decimal"
        min={parameter.min}
        max={parameter.max}
        step={parameter.step}
        placeholder={shortWords(entry)}
        aria-describedby={helpId}
        value={text}
        onChange={(event) => onText(event.target.value)}
      />
    )
  if (parameter.type === 'choice')
    return (
      <select
        id={id}
        className="field"
        aria-describedby={helpId}
        value={text}
        onChange={(event) => onText(event.target.value)}
      >
        <option value="">{`${shortWords(entry)} (default)`}</option>
        {parameter.choices.map((choice) => (
          <option key={String(choice)} value={String(choice)}>
            {String(choice)}
          </option>
        ))}
      </select>
    )
  const on = text === '' ? current === true : text === 'on'
  return (
    <input
      id={id}
      className="parameter-switch"
      type="checkbox"
      role="switch"
      aria-checked={on}
      aria-describedby={helpId}
      checked={on}
      onChange={(event) => onText(event.target.checked ? 'on' : 'off')}
    />
  )
}

const ParameterField = ({
  entry,
  text,
  onText,
  onSetDefault,
}: {
  entry: ParameterDefault
  text: string
  onText: (text: string) => void
  onSetDefault: SetParameterDefault
}) => {
  const id = useId()
  const helpId = `${id}-help`
  const [busy, setBusy] = useState(false)
  const [refusal, setRefusal] = useState<string | null>(null)
  const { parameter, original, team, own } = entry
  const atDefault = ModelParameters.atDefault(entry, text)
  const typed = text.trim() === '' ? null : ModelParameters.parse(parameter, text)
  const said = (value: ParameterValue | null) => ModelParameters.words(parameter, value)
  const keep = async (value: ParameterValue | null, holder: DefaultHolder) => {
    setBusy(true)
    const refused = await onSetDefault(parameter.key, value, holder)
    setBusy(false)
    setRefusal(refused)
  }
  return (
    <div className="parameter-field" data-at-default={atDefault ? 'true' : undefined}>
      <div className="parameter-head">
        <label htmlFor={id} className="type-label">
          {parameter.label}
        </label>
        {atDefault ? <span className="parameter-tag type-label">default</span> : null}
      </div>
      <Control entry={entry} id={id} helpId={helpId} text={text} onText={onText} />
      <p className="quiet type-label parameter-help" id={helpId}>
        {parameter.help}
      </p>
      <p className="quiet type-label parameter-default">
        <span>{defaultLine(entry)}</span>
        {typed?.ok === true && !atDefault ? (
          <>
            <button
              type="button"
              className="text-link"
              disabled={busy}
              aria-label={`Make default for you: ${said(typed.value)} for ${parameter.label}`}
              onClick={() => void keep(typed.value, 'mine')}
            >
              Make default
            </button>
            <button
              type="button"
              className="text-link"
              disabled={busy}
              aria-label={`For the team, make default: ${said(typed.value)} for ${parameter.label}`}
              onClick={() => void keep(typed.value, 'team')}
            >
              For the team
            </button>
          </>
        ) : null}
        {own !== null ? (
          <button
            type="button"
            className="text-link"
            disabled={busy}
            aria-label={`Reset your ${parameter.label} to ${said(team ?? original)}`}
            onClick={() => void keep(null, 'mine')}
          >
            <RotateCcw className="inline-icon" aria-hidden="true" />
            Reset
          </button>
        ) : team !== null ? (
          <button
            type="button"
            className="text-link"
            disabled={busy}
            aria-label={`Reset the team's ${parameter.label} to ${said(original)}`}
            onClick={() => void keep(null, 'team')}
          >
            <RotateCcw className="inline-icon" aria-hidden="true" />
            Reset the team's
          </button>
        ) : null}
      </p>
      {refusal === null ? null : (
        <p className="row-refusal type-label" role="alert">
          {refusal}
        </p>
      )}
    </div>
  )
}

/** The groups of `entries`, in the order the schema first names them. */
const groupsOf = (
  entries: ReadonlyArray<ParameterDefault>,
): Array<[string, ParameterDefault[]]> => {
  const groups = new Map<string, ParameterDefault[]>()
  for (const entry of entries) {
    const group = groups.get(entry.parameter.group) ?? []
    group.push(entry)
    groups.set(entry.parameter.group, group)
  }
  return [...groups]
}

/**
 * The controls of a model's parameters at one `level`: basic ones as fields, advanced ones in a fieldset per group.
 */
export const ParameterControls = ({
  parameters,
  level,
  values,
  onValues,
  onSetDefault,
}: {
  parameters: ReadonlyArray<ParameterDefault>
  level: ParameterLevel
  values: TypedParameters
  onValues: (values: TypedParameters) => void
  onSetDefault: SetParameterDefault
}) => {
  const shown = parameters.filter((entry) => entry.parameter.level === level)
  if (shown.length === 0) return null
  const field = (entry: ParameterDefault) => (
    <ParameterField
      key={entry.parameter.key}
      entry={entry}
      text={values[entry.parameter.key] ?? ''}
      onText={(text) => onValues({ ...values, [entry.parameter.key]: text })}
      onSetDefault={onSetDefault}
    />
  )
  if (level === 'basic') return <div className="parameter-fields">{shown.map(field)}</div>
  return (
    <div className="parameter-groups">
      {groupsOf(shown).map(([group, entries]) => (
        <fieldset key={group} className="parameter-group">
          <legend className="type-label">{group}</legend>
          {entries.map(field)}
        </fieldset>
      ))}
    </div>
  )
}
