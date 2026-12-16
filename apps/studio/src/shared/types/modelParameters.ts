/**
 * A model's parameters (models-and-profiles.md, "Parameters"): each input a model takes, declared with its type,
 * original default, range or choices, help and level, so the studio draws its controls from them. The worker passes
 * the chosen values to the model untouched (studio-worker `docs/local-api.md`, Model options). Overrides of a default
 * are kept apart from the schema, in two layers: the team's, and the caller's own (a member's, or a connected app's)
 * over it; the original stays visible and clearing both returns to it.
 */
import { Codec, type Decoder, isPlainObject, Result } from '../kernel'

export const PARAMETER_LEVELS = ['basic', 'advanced'] as const
/** `basic` shows up front; `advanced` behind Options. */
export type ParameterLevel = (typeof PARAMETER_LEVELS)[number]

export type ParameterValue = number | string | boolean
/** Values by parameter key. */
export type ParameterValues = Readonly<Record<string, ParameterValue>>

type ParameterBase = {
  /** As the model spells it; a dot nests it (`sampling.music.top_k`). */
  readonly key: string
  readonly label: string
  readonly help: string
  readonly level: ParameterLevel
  /** The heading it is drawn under. */
  readonly group: string
  /** What a null default means, said where the default is shown: `Picked for the card`. */
  readonly defaultWords?: string
}

export type NumberParameter = ParameterBase & {
  readonly type: 'number'
  /** Null: the model decides. */
  readonly default: number | null
  readonly min: number
  readonly max: number
  readonly step: number
  readonly whole: boolean
}

export type ChoiceParameter = ParameterBase & {
  readonly type: 'choice'
  readonly default: string | number | null
  readonly choices: ReadonlyArray<string | number>
}

export type ToggleParameter = ParameterBase & {
  readonly type: 'toggle'
  readonly default: boolean | null
}

export type ModelParameter = NumberParameter | ChoiceParameter | ToggleParameter
export type ParameterSchema = ReadonlyArray<ModelParameter>

/**
 * One parameter's defaults: the model's original, the team's override, the caller's own override (a member's, or a
 * connected app's inside it), and the one that applies: their own, else the team's, else the original.
 */
export type ParameterDefault = {
  readonly parameter: ModelParameter
  readonly original: ParameterValue | null
  readonly team: ParameterValue | null
  readonly own: ParameterValue | null
  readonly current: ParameterValue | null
}

/** Whose own overrides a view or a job takes: the caller's (`mine`: a member's, their agents' too) or an app's. */
export type OwnOverrides = 'mine' | `app:${string}`

/** A model's parameters with their defaults, as the studio answers them for one caller or app. */
export type ModelParametersView = {
  readonly modelId: string
  readonly own: OwnOverrides
  readonly parameters: ReadonlyArray<ParameterDefault>
}

/** A model's overrides by layer: the team's, and the caller's own over them. */
export type OverrideLayers = {
  readonly team: ParameterValues
  readonly own: ParameterValues
}

export const OverrideLayers = {
  none: { team: {}, own: {} } as OverrideLayers,
} as const

const quoted = (value: unknown): string =>
  typeof value === 'string' ? JSON.stringify(value) : String(value)

const named = (parameter: ModelParameter): string => `${parameter.label} (${parameter.key})`

/** `value` as `parameter` takes it, or null when it does not fit. */
const fitting = (parameter: ModelParameter, value: unknown): ParameterValue | null => {
  if (parameter.type === 'number') {
    return typeof value === 'number' &&
      Number.isFinite(value) &&
      value >= parameter.min &&
      value <= parameter.max &&
      (!parameter.whole || Number.isInteger(value))
      ? value
      : null
  }
  if (parameter.type === 'choice')
    return parameter.choices.find((choice) => choice === value) ?? null
  return typeof value === 'boolean' ? value : null
}

/** What `parameter` takes, in words. */
const takes = (parameter: ModelParameter): string =>
  parameter.type === 'number'
    ? `${parameter.whole ? 'a whole number' : 'a number'} from ${parameter.min} to ${parameter.max}`
    : parameter.type === 'choice'
      ? `one of ${parameter.choices.join(', ')}`
      : 'on or off'

/** Why `value` does not fit `parameter`, or null when it does. */
const refusal = (parameter: ModelParameter, value: unknown): string | null =>
  fitting(parameter, value) === null
    ? `${named(parameter)} is ${takes(parameter)}, not ${quoted(value)}`
    : null

/** `values` checked against `schema`: every key a parameter of it, every value fitting it. */
const check = (
  schema: ParameterSchema,
  values: Readonly<Record<string, unknown>>,
): Result<ParameterValues, string> => {
  const out: Record<string, ParameterValue> = {}
  for (const [key, value] of Object.entries(values)) {
    const parameter = schema.find((entry) => entry.key === key)
    if (parameter === undefined) {
      return Result.fail(
        `${key} is no parameter of this model; it takes ${schema.map((entry) => entry.key).join(', ') || 'none'}`,
      )
    }
    const fits = fitting(parameter, value)
    if (fits === null) return Result.fail(refusal(parameter, value) ?? named(parameter))
    out[key] = fits
  }
  return Result.ok(out)
}

/** The worker's `options` for `values`: dotted keys nested, as the model spells them. */
const options = (values: ParameterValues): Record<string, unknown> => {
  const out: Record<string, unknown> = {}
  for (const [key, value] of Object.entries(values)) {
    const path = key.split('.')
    let node = out
    for (const step of path.slice(0, -1)) {
      const next = node[step]
      const child: Record<string, unknown> = isPlainObject(next) ? next : {}
      node[step] = child
      node = child
    }
    node[path.at(-1) ?? key] = value
  }
  return out
}

/** A task's `options` with dotted keys again (`ModelParameters.options` undone); a leaf that is no value is left out. */
const flatten = (nested: Readonly<Record<string, unknown>>, prefix = ''): ParameterValues =>
  Object.fromEntries(
    Object.entries(nested).flatMap(([key, value]): Array<[string, ParameterValue]> => {
      const path = prefix === '' ? key : `${prefix}.${key}`
      if (isPlainObject(value)) return Object.entries(flatten(value, path))
      return typeof value === 'number' || typeof value === 'string' || typeof value === 'boolean'
        ? [[path, value]]
        : []
    }),
  )

/** `values`' value of `parameter`, or null when it sets none or one the schema no longer allows. */
const allowed = (parameter: ModelParameter, values: ParameterValues): ParameterValue | null => {
  const value = values[parameter.key]
  return value !== undefined && refusal(parameter, value) === null ? value : null
}

/** Each parameter's defaults; an override the schema no longer allows is none. */
const defaults = (
  schema: ParameterSchema,
  layers: OverrideLayers,
): ReadonlyArray<ParameterDefault> =>
  schema.map((parameter) => {
    const team = allowed(parameter, layers.team)
    const own = allowed(parameter, layers.own)
    return {
      parameter,
      original: parameter.default,
      team,
      own,
      current: own ?? team ?? parameter.default,
    }
  })

/** The values a task is made with: the overrides, the asked values over them. */
const forTask = (overrides: ParameterValues, asked: ParameterValues): ParameterValues => ({
  ...overrides,
  ...asked,
})

const TRUE_WORDS = ['true', 'on', 'yes']
const FALSE_WORDS = ['false', 'off', 'no']

/** A value typed as text (the composer's fields, the CLI's operand), read for `parameter`. */
const parse = (parameter: ModelParameter, text: string): Result<ParameterValue, string> => {
  const trimmed = text.trim()
  const value: unknown =
    parameter.type === 'toggle'
      ? TRUE_WORDS.includes(trimmed.toLowerCase())
        ? true
        : FALSE_WORDS.includes(trimmed.toLowerCase())
          ? false
          : trimmed
      : parameter.type === 'number'
        ? trimmed === ''
          ? trimmed
          : Number(trimmed)
        : (parameter.choices.find((choice) => String(choice) === trimmed) ?? trimmed)
  const fits = fitting(parameter, value)
  return fits === null
    ? Result.fail(refusal(parameter, value) ?? named(parameter))
    : Result.ok(fits)
}

/** A value as the studio says it: `on`, `1.5`, or the words for the model's own choice. */
const words = (parameter: ModelParameter, value: ParameterValue | null): string =>
  value === null
    ? (parameter.defaultWords ?? "the model's own")
    : typeof value === 'boolean'
      ? value
        ? 'on'
        : 'off'
      : String(value)

/** Whether `text`, as typed for a parameter, leaves it at its current default: empty, or that default typed out. */
const atDefault = (entry: ParameterDefault, text: string): boolean => {
  if (text.trim() === '') return true
  const parsed = parse(entry.parameter, text)
  return parsed.ok && parsed.value === entry.current
}

/** The schema a list of defaults was drawn from. */
const schemaOf = (entries: ReadonlyArray<ParameterDefault>): ParameterSchema =>
  entries.map((entry) => entry.parameter)

/** The overridden values among a list of defaults: the caller's own over the team's. */
const overridesOf = (entries: ReadonlyArray<ParameterDefault>): ParameterValues =>
  Object.fromEntries(
    entries.flatMap((entry) => {
      const value = entry.own ?? entry.team
      return value === null ? [] : [[entry.parameter.key, value] as const]
    }),
  )

export const ModelParameters = {
  refusal,
  check,
  options,
  flatten,
  defaults,
  forTask,
  parse,
  words,
  atDefault,
  schemaOf,
  overridesOf,
} as const

const base = {
  key: Codec.parsed(
    (value) =>
      typeof value === 'string' && /^[a-z][a-z0-9_]*(\.[a-z0-9_]+)*$/u.test(value) ? value : null,
    'a key as the model spells it',
  ),
  label: Codec.string,
  help: Codec.string,
  level: Codec.oneOf(PARAMETER_LEVELS),
  group: Codec.string,
  defaultWords: Codec.optional(Codec.string),
}

const numberParameter: Decoder<NumberParameter> = Codec.object({
  ...base,
  type: Codec.literal('number'),
  default: Codec.nullable(Codec.number),
  min: Codec.number,
  max: Codec.number,
  step: Codec.number,
  whole: Codec.boolean,
})

const choiceParameter: Decoder<ChoiceParameter> = Codec.object({
  ...base,
  type: Codec.literal('choice'),
  default: Codec.nullable(Codec.union(Codec.string, Codec.number)),
  choices: Codec.array(Codec.union(Codec.string, Codec.number)),
})

const toggleParameter: Decoder<ToggleParameter> = Codec.object({
  ...base,
  type: Codec.literal('toggle'),
  default: Codec.nullable(Codec.boolean),
})

const parameter: Decoder<ModelParameter> = (value) => {
  const decoded = Codec.union(numberParameter, choiceParameter, toggleParameter)(value)
  if (!decoded.ok || decoded.value.default === null) return decoded
  const refused = refusal(decoded.value, decoded.value.default)
  return refused === null
    ? decoded
    : Result.fail({ message: `its default does not fit: ${refused}`, path: decoded.value.key })
}

/** A stored schema: each parameter whole, its default fitting it, each key once. */
export const decodeParameterSchema: Decoder<ParameterSchema> = (value) => {
  const decoded = Codec.array(parameter)(value)
  if (!decoded.ok) return decoded
  const keys = decoded.value.map((entry) => entry.key)
  const twice = keys.find((key, index) => keys.indexOf(key) !== index)
  return twice === undefined ? decoded : Result.fail({ message: `${twice} is declared twice` })
}

/** Values by key: numbers, words and switches. */
export const decodeParameterValues: Decoder<ParameterValues> = Codec.record(
  Codec.union(Codec.number, Codec.string, Codec.boolean),
)

export const decodeParameterDefault: Decoder<ParameterDefault> = Codec.object({
  parameter,
  original: Codec.nullable(Codec.union(Codec.number, Codec.string, Codec.boolean)),
  team: Codec.nullable(Codec.union(Codec.number, Codec.string, Codec.boolean)),
  own: Codec.nullable(Codec.union(Codec.number, Codec.string, Codec.boolean)),
  current: Codec.nullable(Codec.union(Codec.number, Codec.string, Codec.boolean)),
})

const isOwnOverrides = (value: unknown): value is OwnOverrides =>
  value === 'mine' || (typeof value === 'string' && /^app:[a-z][a-z0-9-]{0,39}$/u.test(value))

/** `mine`, or `app:<id>`. */
export const decodeOwnOverrides: Decoder<OwnOverrides> = Codec.parsed(
  (value) => (isOwnOverrides(value) ? value : null),
  'mine, or app:<id>',
)

export const decodeModelParametersView: Decoder<ModelParametersView> = Codec.object({
  modelId: Codec.string,
  own: decodeOwnOverrides,
  parameters: Codec.array(decodeParameterDefault),
})
