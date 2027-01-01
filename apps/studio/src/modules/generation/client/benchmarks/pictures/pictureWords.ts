// The benchmark of picture models in plain words.
import type {
  BenchModel,
  BenchResult,
  ComparedModel,
  Standing,
} from '../../../../../shared/pictureBenchmark/pictureBenchmark'
import type { BenchMode } from '../../../../../shared/types/bench'

/** As the page of the models names the same work. */
export const MODE_WORDS: Readonly<
  Record<BenchMode, { readonly name: string; readonly does: string }>
> = {
  removal: { name: 'Remove', does: 'remove things' },
  edit: { name: 'Change', does: 'change pictures' },
  generate: { name: 'Make', does: 'make pictures' },
}

const percent = new Intl.NumberFormat('en-GB', { style: 'percent', maximumFractionDigits: 1 })
export const shareWords = (share: number): string => percent.format(share)

const dateWords = new Intl.DateTimeFormat('en-GB', { dateStyle: 'medium' })
export const dayOf = (at: string): string => dateWords.format(new Date(at))

export const usd = (value: number): string =>
  value === 0 ? 'free' : `$${value.toFixed(value < 0.01 ? 4 : 3)}`

export const secondsWords = (seconds: number): string =>
  `${seconds < 10 ? seconds.toFixed(1) : Math.round(seconds)} s`

/** What one picture took: "$0.024 · 6.4 s". */
export const tookWords = ({ costUsd, seconds }: Pick<BenchResult, 'costUsd' | 'seconds'>): string =>
  [costUsd === null ? [] : usd(costUsd), seconds === null ? [] : secondsWords(seconds)]
    .flat()
    .join(' · ')

/** What a picture that passes takes: "$0.04 a pass · 12 s". */
export const standingWords = ({ costPerPassUsd, meanSeconds }: Standing): string =>
  [
    costPerPassUsd === null ? [] : costPerPassUsd === 0 ? 'free' : `${usd(costPerPassUsd)} a pass`,
    meanSeconds === null ? [] : secondsWords(meanSeconds),
  ]
    .flat()
    .join(' · ')

const LACKS: Readonly<Record<BenchModel['availability'], string>> = {
  ready: 'Not run yet',
  'needs-key': 'Needs a key',
  'needs-setup': 'Needs setting up',
  unavailable: 'Cannot be had',
}
export const lackWords = ({ availability }: Pick<BenchModel, 'availability'>): string =>
  LACKS[availability]

/** A model in the list to choose from: who makes it, and how it did. */
export const optionWords = ({ label, provider, standing, ...model }: ComparedModel): string =>
  [
    label,
    provider,
    standing.run === 0 ? lackWords(model) : `${standing.passed} of ${standing.run}`,
    model.usage === 'production' ? [] : 'research only',
  ]
    .flat()
    .join(' · ')

/** The pictures a result may have: as the model returned it, as it would ship, and that with its colours matched. */
export const VARIANTS = [
  { id: 'raw', label: 'Raw' },
  { id: 'composite', label: 'Composite' },
  { id: 'matched', label: 'Colour-matched' },
] as const
export type Variant = (typeof VARIANTS)[number]['id']

/** The picture a cell shows: the one asked for, else the nearest one there is. */
export const shownOf = (
  { pictures }: Pick<BenchResult, 'pictures'>,
  asked: Variant,
): { readonly file: string; readonly variant: Variant } | null => {
  const nearest: Readonly<Record<Variant, readonly Variant[]>> = {
    raw: ['raw'],
    composite: ['composite', 'raw'],
    matched: ['matched', 'composite', 'raw'],
  }
  for (const variant of nearest[asked]) {
    const file = pictures[variant]
    if (file !== null) return { file, variant }
  }
  return null
}
