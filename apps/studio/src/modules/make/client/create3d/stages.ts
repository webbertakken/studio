// The stages of the Create workflow (information-architecture.md, Make: 3D; models-and-profiles.md, "Chained mesh
// model"): a model's parameter groups, in the order its schema names them. A group whose name, in lower case, is the
// key of one of its toggles can be switched off; the names in lower case are the stages a worker reports.
import type { JobProgress } from '../../../../shared/types/jobProgress'
import {
  ModelParameters,
  type ParameterDefault,
  type ParameterValue,
  type ParameterValues,
} from '../../../../shared/types/modelParameters'
import type { TypedParameters } from '../typedParameters'

export type Stage = {
  /** As the model's schema names its group: `Refine`. */
  readonly name: string
  /** As a worker reports it: `refine`. */
  readonly key: string
  /** The toggle that switches the stage on or off; null for a stage that always runs. */
  readonly switch: ParameterDefault | null
  /** Its settings, the switch left out, in the schema's order. */
  readonly settings: ReadonlyArray<ParameterDefault>
}

/** Where a stage of a run in flight is. */
export type StageState = {
  readonly name: string
  readonly state: 'waiting' | 'running' | 'done'
}

const groupedNumber = new Intl.NumberFormat('en-GB')

/** A value as a chip says it: a number with its thousands apart, else the studio's words for it. */
const shortWords = (entry: ParameterDefault, value: ParameterValue | null): string =>
  typeof value === 'number'
    ? groupedNumber.format(value)
    : ModelParameters.words(entry.parameter, value)

/** The value typed for a parameter, else its current default. */
const valueOf = (entry: ParameterDefault, values: TypedParameters): ParameterValue | null => {
  const text = values[entry.parameter.key]?.trim() ?? ''
  if (text === '') return entry.current
  const parsed = ModelParameters.parse(entry.parameter, text)
  return parsed.ok ? parsed.value : entry.current
}

/** The stages of a model with these parameters; none for a model that declares none. */
const of = (parameters: ReadonlyArray<ParameterDefault>): ReadonlyArray<Stage> => {
  const groups = new Map<string, ParameterDefault[]>()
  for (const entry of parameters) {
    groups.set(entry.parameter.group, [...(groups.get(entry.parameter.group) ?? []), entry])
  }
  return [...groups].map(([name, entries]) => {
    const key = name.toLowerCase()
    const toggle =
      entries.find((entry) => entry.parameter.type === 'toggle' && entry.parameter.key === key) ??
      null
    return { name, key, switch: toggle, settings: entries.filter((entry) => entry !== toggle) }
  })
}

/** Whether a stage runs, as the composer stands: its switch as typed, else its default; a stage without one runs. */
const isOn = (stage: Stage, values: TypedParameters): boolean =>
  stage.switch === null || valueOf(stage.switch, values) !== false

/** What a stage's chip says after its name: `off`, or its first basic setting (`steps 50`); empty without one. */
const summary = (stage: Stage, values: TypedParameters): string => {
  if (!isOn(stage, values)) return 'off'
  const main = stage.settings.find((entry) => entry.parameter.level === 'basic')
  if (main === undefined) return ''
  return `${main.parameter.label.toLowerCase()} ${shortWords(main, valueOf(main, values))}`
}

/** How many of a stage's settings are typed away from their defaults. */
const changed = (stage: Stage, values: TypedParameters): number =>
  stage.settings.filter(
    (entry) => !ModelParameters.atDefault(entry, values[entry.parameter.key] ?? ''),
  ).length

/**
 * The values a run asks: what is typed, without the settings of a stage that is switched off, and with that stage's
 * switch said out loud, so the run is off whatever the default becomes.
 */
const asked = (stages: ReadonlyArray<Stage>, values: TypedParameters): TypedParameters => {
  const off = stages.filter((stage) => !isOn(stage, values))
  const silenced = new Set(
    off.flatMap((stage) => stage.settings.map((entry) => entry.parameter.key)),
  )
  return {
    ...Object.fromEntries(Object.entries(values).filter(([key]) => !silenced.has(key))),
    ...Object.fromEntries(
      off.flatMap((stage) => (stage.switch ? [[stage.switch.parameter.key, 'off']] : [])),
    ),
  }
}

/** A run's settings as the composer types them, so its next run starts from them. */
const typedFrom = (
  parameters: ReadonlyArray<ParameterDefault>,
  made: ParameterValues,
): TypedParameters =>
  Object.fromEntries(
    parameters.flatMap((entry): Array<[string, string]> => {
      const value = made[entry.parameter.key]
      if (value === undefined || value === entry.current) return []
      return [
        [entry.parameter.key, typeof value === 'boolean' ? (value ? 'on' : 'off') : String(value)],
      ]
    }),
  )

/** The stages a run made with `made` goes through: those not switched off, by what it was made with. */
const ofRun = (stages: ReadonlyArray<Stage>, made: ParameterValues): ReadonlyArray<Stage> =>
  stages.filter((stage) => {
    if (stage.switch === null) return true
    return (made[stage.switch.parameter.key] ?? stage.switch.original) !== false
  })

/**
 * Where each stage of a run in flight is, from the stage its worker last named: the ones before it are done, the
 * ones after it wait. The worker's own count is the truth: when it differs from the model's stages (a model changed
 * since), the run is shown as the one stage the worker names.
 */
const states = (
  stages: ReadonlyArray<Stage>,
  made: ParameterValues,
  progress: JobProgress | null,
): ReadonlyArray<StageState> => {
  const running = ofRun(stages, made)
  if (progress === null) return running.map((stage) => ({ name: stage.name, state: 'waiting' }))
  if (progress.steps !== running.length) {
    return [{ name: `${progress.stage}, ${progress.step} of ${progress.steps}`, state: 'running' }]
  }
  return running.map((stage, index) => ({
    name: stage.name,
    state: index + 1 < progress.step ? 'done' : index + 1 === progress.step ? 'running' : 'waiting',
  }))
}

/** The settings of a run that differ from the model's own, as words: `Refine off`, `Triangles 80,000`. */
const madeWith = (
  parameters: ReadonlyArray<ParameterDefault>,
  made: ParameterValues,
): ReadonlyArray<string> =>
  parameters.flatMap((entry) => {
    const value = made[entry.parameter.key]
    if (value === undefined || value === entry.original) return []
    return [`${entry.parameter.label} ${shortWords(entry, value)}`]
  })

/**
 * About how long each stage takes on a warm machine, in seconds: measured on an RTX 4090 with the model's own
 * settings (studio-worker `docs/engines/torch.md`, Budgets).
 */
const STAGE_SECONDS: Readonly<Record<string, number>> = { shape: 130, refine: 230, texture: 90 }
/** A stage nothing was measured for. */
const UNMEASURED_STAGE_SECONDS = 60

/** The price and the wait of a run, said before the press: free, and about how long its stages take together. */
const waitWords = (stages: ReadonlyArray<Stage>, values: TypedParameters): string => {
  if (stages.length === 0) return 'free · a few minutes'
  const seconds = stages
    .filter((stage) => isOn(stage, values))
    .reduce((sum, stage) => sum + (STAGE_SECONDS[stage.key] ?? UNMEASURED_STAGE_SECONDS), 0)
  return `free · about ${Math.max(1, Math.round(seconds / 60))} min`
}

export const Stages = {
  of,
  isOn,
  summary,
  changed,
  asked,
  typedFrom,
  ofRun,
  states,
  madeWith,
  waitWords,
} as const
