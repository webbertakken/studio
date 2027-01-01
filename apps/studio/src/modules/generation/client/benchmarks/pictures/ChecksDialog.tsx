// The checks behind a result, one at a time: what it found, the pictures where it looked, and its numbers.
import { X } from 'lucide-react'
import { Fragment, type KeyboardEvent, useEffect, useId, useRef } from 'react'
import { Pill, StateWord } from '../../../../../design/controls'
import type { ComparedCase } from '../../../../../shared/pictureBenchmark/pictureBenchmark'
import { ReportButton } from '../../../../reports/client/ReportEntry'
import { Boxes, Frame, WHOLE, type Zoom } from './CasePicture'
import type { Check } from './checks'

const STEPS: Readonly<Partial<Record<string, 1 | -1>>> = {
  ArrowLeft: -1,
  ArrowUp: -1,
  ArrowRight: 1,
  ArrowDown: 1,
}

/** The spot that has to stay in its place for `middle` to come to the middle, as far as the picture reaches. */
const originFor = (middle: number, scale: number): number =>
  Math.min(1, Math.max(0, (middle * scale - 0.5) / (scale - 1)))

/** As near as the whole box still fits with some room around it. */
const zoomOf = ({ box }: Check): Zoom => {
  if (box === null) return WHOLE
  const { left, top, right, bottom } = box.box
  const scale = Math.min(4, 0.7 / Math.max(right - left, bottom - top))
  if (scale <= 1) return WHOLE
  return {
    scale,
    x: originFor((left + right) / 2, scale),
    y: originFor((top + bottom) / 2, scale),
  }
}

type Props = {
  readonly one: ComparedCase
  /** Whose result it is, and which picture of it. */
  readonly name: string
  readonly file: string | null
  readonly checks: readonly Check[]
  readonly at: number
  readonly onMove: (at: number) => void
  readonly onClose: () => void
}

const Panes = ({
  one,
  name,
  file,
  check,
}: Pick<Props, 'one' | 'name' | 'file'> & { check: Check }) => {
  const zoom = zoomOf(check)
  const { original } = one
  const paneOf = (shown: string, label: string, words: string, over: string | null = null) => (
    <figure className={over === null ? undefined : 'pb-difference'}>
      <Frame file={shown} label={label} size={one} zoom={zoom} over={over}>
        <Boxes boxes={one.boxes} zoom={zoom} marked={check.box?.id} />
      </Frame>
      <figcaption>{words}</figcaption>
    </figure>
  )
  return (
    <div className="pb-panes">
      {original === null ? null : paneOf(original, 'The original', 'Original')}
      {file === null ? null : paneOf(file, `What ${name} made`, name)}
      {original === null || file === null
        ? null
        : paneOf(original, 'What differs between the two', 'What differs; black is the same', file)}
    </div>
  )
}

export const ChecksDialog = ({ one, name, file, checks, at, onMove, onClose }: Props) => {
  const dialog = useRef<HTMLDialogElement>(null)
  const titleId = useId()
  useEffect(() => {
    const element = dialog.current
    if (element && !element.open) element.showModal()
    return () => element?.close()
  }, [])
  const check = checks[at]
  if (check === undefined) return null
  const step = (by: number) => onMove((at + by + checks.length) % checks.length)
  const walk = (event: KeyboardEvent) => {
    const by = STEPS[event.key]
    if (by === undefined || checks.length < 2) return
    event.preventDefault()
    step(by)
  }
  const facts: Check['numbers'] = [
    ...(check.box === null ? [] : ([['Asked', check.box.instruction]] as const)),
    ...check.numbers,
    ['To pass', check.rule],
  ]
  return (
    <dialog
      ref={dialog}
      className="pb-checks"
      aria-labelledby={titleId}
      onKeyDown={walk}
      onCancel={(event) => {
        event.preventDefault()
        onClose()
      }}
    >
      <div className="pb-checks-head">
        <div aria-live="polite">
          <h2 className="type-title" id={titleId}>
            {check.title}
          </h2>
          <p>
            {check.isPassed === null ? null : (
              <>
                <StateWord state={check.isPassed ? 'done' : 'failed'}>
                  {check.isPassed ? 'Passed' : 'Failed'}
                </StateWord>{' '}
              </>
            )}
            {check.found}
          </p>
        </div>
        <ReportButton dialog="A check of a picture" />
        <button type="button" className="pb-close" aria-label="Close" onClick={onClose}>
          <X aria-hidden="true" className="inline-icon" />
        </button>
      </div>
      <Panes one={one} name={name} file={file} check={check} />
      <dl className="facts">
        {facts.map(([fact, value]) => (
          <Fragment key={fact}>
            <dt>{fact}</dt>
            <dd>{value}</dd>
          </Fragment>
        ))}
      </dl>
      {checks.length < 2 ? null : (
        <div className="pb-checks-foot">
          <Pill variant="quiet" onClick={() => step(-1)}>
            Back
          </Pill>
          <span className="quiet tabular">
            {at + 1} of {checks.length}
          </span>
          <Pill onClick={() => step(1)}>Next</Pill>
        </div>
      )}
    </dialog>
  )
}
