// How the two models stand over all cases, and which one does the work.
import { useSettle } from '../../../../../client/useSettle'
import { Pill } from '../../../../../design/controls'
import { runnableIn } from '../../../../../shared/hosted/routes'
import type {
  Comparison,
  ComparedModel,
} from '../../../../../shared/pictureBenchmark/pictureBenchmark'
import type { BenchMode } from '../../../../../shared/types/bench'
import type { PutToWork } from './picturesApi'
import { dayOf, lackWords, MODE_WORDS, standingWords, usd } from './pictureWords'

/** Gives the work to a model: the owner's press alone. */
const GiveWork = ({
  mode,
  model,
  putToWork,
  onGiven,
}: {
  readonly mode: BenchMode
  readonly model: ComparedModel
  readonly putToWork: PutToWork
  readonly onGiven: () => Promise<void>
}) => {
  const { refusal, busy, settle } = useSettle(onGiven)
  return (
    <>
      <Pill disabled={busy} onClick={() => void settle(() => putToWork(mode, model.id))}>
        Let it {MODE_WORDS[mode].does}
      </Pill>
      {refusal === undefined ? null : (
        <p className="row-refusal" role="alert">
          {refusal}
        </p>
      )}
    </>
  )
}

export type Work = {
  readonly putToWork: PutToWork
  readonly onGiven: () => Promise<void>
}

type StandingProps = {
  readonly model: ComparedModel
  readonly shown: Comparison
  /** Null for who may not choose. */
  readonly work: Work | null
}

export const StandingOf = ({
  model,
  shown: { mode, chosen, recommended },
  work,
}: StandingProps) => {
  const { standing } = model
  const isAtWork = chosen?.modelId === model.id
  const marks = [
    isAtWork ? `At work since ${dayOf(chosen.since)}` : [],
    recommended?.modelId === model.id ? 'Recommended' : [],
    model.usage === 'production' ? [] : 'For research only',
  ].flat()
  const mayWork = model.usage === 'production' && runnableIn(model.id, mode)
  return (
    <section className="pb-standing" aria-label={model.label}>
      <p className="pb-cell-name" aria-hidden="true">
        {model.label}
      </p>
      <p className="pb-passed">
        {standing.run === 0 ? (
          lackWords(model)
        ) : (
          <>
            <strong>
              {standing.passed} of {standing.run}
            </strong>{' '}
            good
          </>
        )}
      </p>
      {standing.run === 0 ? null : (
        <p className="quiet type-label tabular">{standingWords(standing)}</p>
      )}
      {marks.length === 0 ? null : <p className="type-label">{marks.join(' · ')}</p>}
      {work === null || isAtWork || !mayWork ? null : (
        <GiveWork key={model.id} mode={mode} model={model} {...work} />
      )}
    </section>
  )
}

type Row = {
  readonly name: string
  readonly of: (model: ComparedModel) => string | number | null
}

const NUMBERS: readonly Row[] = [
  {
    name: 'Ran',
    of: ({ standing: { run, failedRuns } }) =>
      failedRuns === 0 ? run : `${run}, ${failedRuns} without a picture`,
  },
  { name: 'Passed every check', of: ({ standing }) => standing.measured },
  { name: 'The same, colour-matched', of: ({ standing }) => standing.measuredMatched },
  { name: 'Changed more than asked', of: ({ standing }) => standing.composited },
  { name: 'The whole picture moved', of: ({ standing }) => standing.drifted },
  { name: 'You and the agent disagree', of: ({ standing }) => standing.disagreements },
  {
    name: 'Price of a picture',
    of: ({ priceUsd }) => (priceUsd === null ? null : usd(priceUsd)),
  },
  {
    name: 'Changes by itself',
    of: ({ noiseFloor }) =>
      noiseFloor === null
        ? null
        : `up to ${noiseFloor.p99} of 255; from ${noiseFloor.threshold} on it counts`,
  },
  { name: 'Licence', of: ({ licence }) => licence },
  { name: 'Note', of: ({ note }) => (note.trim() === '' ? null : note) },
]

/** Of a picture made from words alone, nothing can lie outside a box or move. */
const OF_CHANGES: ReadonlySet<string> = new Set([
  'The same, colour-matched',
  'Changed more than asked',
  'The whole picture moved',
])

export const AllNumbers = ({
  models,
  mode,
}: {
  readonly models: readonly ComparedModel[]
  readonly mode: BenchMode
}) => {
  const rows = NUMBERS.filter(({ name }) => mode !== 'generate' || !OF_CHANGES.has(name))
    .map(({ name, of }) => ({
      name,
      values: models.map((model) => ({ id: model.id, value: of(model) })),
    }))
    .filter(({ values }) => values.some(({ value }) => value !== null))
  return (
    <details className="pb-numbers">
      <summary className="text-link">All numbers</summary>
      <table>
        <thead>
          <tr>
            <th scope="col">
              <span className="visually-hidden">Number</span>
            </th>
            {models.map(({ id, label }) => (
              <th key={id} scope="col">
                {label}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map(({ name, values }) => (
            <tr key={name}>
              <th scope="row">{name}</th>
              {values.map(({ id, value }) => (
                <td key={id}>{value ?? '–'}</td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </details>
  )
}
