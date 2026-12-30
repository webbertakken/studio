import { Undo2 } from 'lucide-react'
import { REFUSED_FOR, type Refusal, type RefusedFor } from '../../../../shared/casting/steering'
import { handsFree } from '../handsFree'

/** A sound or a song turned down in one press, with the reason, and that taken back. */

export const REASONS = [
  { why: 'wrong', key: 'A' },
  { why: 'ugly', key: 'S' },
  { why: 'tiring', key: 'D' },
  { why: 'alike', key: 'F' },
] as const satisfies readonly { why: RefusedFor; key: string }[]

const capital = (words: string): string => words.replace(/^./u, (letter) => letter.toUpperCase())

export type RefuseProps = {
  readonly refusal: Refusal | null
  readonly hasKeys: boolean
  readonly onRefuse: (why: RefusedFor) => void
  readonly onForgive: () => void
}

export const Refuse = ({ refusal, hasKeys, onRefuse, onForgive }: RefuseProps) => (
  <fieldset className="cast-refuse" aria-label="Turn it down">
    <span className="cast-quiet">{refusal === null ? 'Not this one?' : 'Turned down:'}</span>
    {REASONS.map(({ why, key }) => (
      <button
        key={why}
        type="button"
        className="chip"
        aria-pressed={refusal?.why === why}
        {...handsFree}
        onClick={() => (refusal?.why === why ? onForgive() : onRefuse(why))}
      >
        {capital(REFUSED_FOR[why])}
        {hasKeys ? <kbd aria-hidden>{key}</kbd> : null}
      </button>
    ))}
    {refusal === null ? null : (
      <button type="button" className="cast-link" {...handsFree} onClick={onForgive}>
        <Undo2 aria-hidden /> Take that back
      </button>
    )}
  </fieldset>
)
