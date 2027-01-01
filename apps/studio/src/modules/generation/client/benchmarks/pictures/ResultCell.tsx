// What one model made of a case: the picture, who let it pass and why, its checks, its price and its time.
import { useState } from 'react'
import { Chip, StateWord } from '../../../../../design/controls'
import type {
  ComparedCase,
  ComparedModel,
  ShownResult,
} from '../../../../../shared/pictureBenchmark/pictureBenchmark'
import { passes } from '../../../../../shared/pictureBenchmark/standing'
import { failureWords } from '../../failureWords'
import { CasePicture, type Zoom } from './CasePicture'
import { type Check, checksOf, tallyOf } from './checks'
import { ChecksDialog } from './ChecksDialog'
import { lackWords, shownOf, tookWords, type Variant, VARIANTS } from './pictureWords'

/** How the pictures of a case are looked at, the same for all of them. */
export type Look = {
  readonly variant: Variant
  readonly hasBoxes: boolean
  /** Whether the original lies over what was made of it now. */
  readonly isOriginalShown: boolean
  readonly zoom: Zoom
}

const labelOf = (variant: Variant): string =>
  VARIANTS.find(({ id }) => id === variant)?.label ?? variant

/** Whose word counts, and why. */
const Word = ({ result }: { readonly result: ShownResult }) => {
  const { owner, agent, status, error } = result
  const isPassed = passes(result)
  const by = owner.verdict !== null ? 'You' : agent !== null ? 'The agent' : 'The checks'
  const verdict =
    status === 'failed' && owner.verdict === null
      ? `No picture: ${failureWords(error)}`
      : `${by}: ${isPassed ? 'good' : 'not good'}`
  const overruled = owner.verdict !== null && agent !== null && agent.verdict !== owner.verdict
  return (
    <div className="pb-word">
      <p>
        <StateWord state={isPassed ? 'done' : 'failed'}>{verdict}</StateWord>
      </p>
      {owner.note === null ? null : <p>{owner.note}</p>}
      {agent === null || (agent.reason === null && !overruled) ? null : (
        <p className="quiet">
          {overruled ? `The agent: ${agent.verdict === 'pass' ? 'good' : 'not good'}. ` : null}
          {agent.reason}
        </p>
      )}
      {error === null ? null : (
        <details>
          <summary className="text-link">What the machine said</summary>
          <pre className="pb-error">{error}</pre>
        </details>
      )}
    </div>
  )
}

const ChecksChip = ({
  checks,
  onOpen,
}: {
  readonly checks: readonly Check[]
  /** At the first one that failed, as that is the one to look at. */
  readonly onOpen: (at: number) => void
}) => {
  const { all, passed } = tallyOf(checks)
  const failed = checks.findIndex(({ isPassed }) => isPassed === false)
  return (
    <Chip aria-haspopup="dialog" onClick={() => onOpen(Math.max(0, failed))}>
      {passed} of {all} checks
    </Chip>
  )
}

type CellProps = {
  readonly one: ComparedCase
  readonly model: ComparedModel
  readonly look: Look
  readonly onZoom: (zoom: Zoom) => void
}

const Made = ({ one, model, look, onZoom, result }: CellProps & { result: ShownResult }) => {
  const [openAt, setOpenAt] = useState<number | null>(null)
  const shown = shownOf(result, look.variant)
  const checks = checksOf(
    shown?.variant === 'matched' ? result.matchedMetrics : result.metrics,
    one,
  )
  return (
    <>
      {shown === null ? (
        <p className="pb-none" style={{ aspectRatio: `${one.width} / ${one.height}` }}>
          No picture
        </p>
      ) : (
        <CasePicture
          file={shown.file}
          label={`${model.label} on ${one.title}`}
          size={one}
          boxes={look.hasBoxes ? one.boxes : []}
          original={look.isOriginalShown ? one.original : null}
          mark={
            look.isOriginalShown
              ? 'Original'
              : shown.variant === look.variant
                ? undefined
                : labelOf(shown.variant)
          }
          zoom={look.zoom}
          onZoom={onZoom}
        />
      )}
      <Word result={result} />
      <div className="pb-facts">
        {checks.length === 0 ? null : <ChecksChip checks={checks} onOpen={setOpenAt} />}
        <span className="quiet type-label tabular">{tookWords(result)}</span>
      </div>
      {openAt === null ? null : (
        <ChecksDialog
          one={one}
          name={shown === null ? model.label : `${model.label}, ${labelOf(shown.variant)}`}
          file={shown?.file ?? null}
          checks={checks}
          at={Math.min(openAt, checks.length - 1)}
          onMove={setOpenAt}
          onClose={() => setOpenAt(null)}
        />
      )}
    </>
  )
}

export const ResultCell = (props: CellProps) => {
  const { one, model } = props
  const result = one.results[model.id]
  return (
    <section className="pb-cell" aria-label={model.label}>
      <p className="pb-cell-name" aria-hidden="true">
        {model.label}
      </p>
      {result === undefined ? (
        <p className="pb-none" style={{ aspectRatio: `${one.width} / ${one.height}` }}>
          {lackWords(model)}
        </p>
      ) : (
        <Made {...props} result={result} />
      )}
    </section>
  )
}
