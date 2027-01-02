// What one model made of a case: the picture, who let it pass and why, its checks, its price and its time.
import { startTransition, useOptimistic, useState } from 'react'
import { useSettle } from '../../../../../client/useSettle'
import { Chip, StateWord } from '../../../../../design/controls'
import type {
  ComparedCase,
  ComparedModel,
  OwnerSaid,
  ShownResult,
} from '../../../../../shared/pictureBenchmark/pictureBenchmark'
import { passes } from '../../../../../shared/pictureBenchmark/standing'
import { failureWords } from '../../failureWords'
import { CasePicture, type Zoom } from './CasePicture'
import { type Check, checksOf, tallyOf } from './checks'
import { ChecksDialog } from './ChecksDialog'
import { OwnerWord } from './OwnerWord'
import type { Say } from './picturesApi'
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

/** What the agent thought of it, or else the checks, and why. The owner's own word stands in what he pressed. */
const Word = ({ result }: { readonly result: ShownResult }) => {
  const { agent, status, error } = result
  const isGood = passes({ ...result, owner: { verdict: null, note: null } })
  const verdict =
    status === 'failed'
      ? `No picture: ${failureWords(error)}`
      : `${agent === null ? 'The checks' : 'The agent'}: ${isGood ? 'good' : 'not good'}`
  return (
    <div className="pb-word">
      <p>
        <StateWord state={isGood ? 'done' : 'failed'}>{verdict}</StateWord>
      </p>
      {agent === null || agent.reason === null ? null : <p className="quiet">{agent.reason}</p>}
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

/** How the owner judges, and what reads the page again once it is kept. */
export type Judging = {
  readonly say: Say
  readonly onSaid: () => Promise<void>
}

type CellProps = {
  readonly one: ComparedCase
  readonly model: ComparedModel
  readonly look: Look
  readonly onZoom: (zoom: Zoom) => void
  readonly judging: Judging
}

const Made = ({
  one,
  model,
  look,
  onZoom,
  judging,
  result,
}: CellProps & { result: ShownResult }) => {
  const [openAt, setOpenAt] = useState<number | null>(null)
  /** Shown as it is pressed; it goes back when it could not be kept. */
  const [said, setSaid] = useOptimistic(result.owner)
  const { refusal, settle } = useSettle(judging.onSaid)
  const say = (next: OwnerSaid) =>
    new Promise<boolean>((resolve) => {
      startTransition(async () => {
        setSaid(next)
        resolve(await settle(() => judging.say(result, next)))
      })
    })
  const label = `${model.label} on ${one.title}`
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
          label={label}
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
      <OwnerWord of={label} said={said} onSay={say} />
      {refusal === undefined ? null : (
        <p className="row-refusal" role="alert">
          Not kept: {refusal}
        </p>
      )}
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
    <article className="pb-cell" aria-label={model.label}>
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
    </article>
  )
}
