import type { BenchTest } from '../../../../shared/listening/benchmarkReading'
import type { BenchedJudge } from '../../../../shared/listening/judgeBenchmark'
import { Tens } from './Tens'
import { cautionWords, markWords } from './words'

export type OpenedCell = { readonly test: string; readonly judge: string }

export type CellProps = {
  readonly test: BenchTest
  readonly judge: BenchedJudge
  readonly opened: OpenedCell | null
  /** Opens the cases behind a number; absent for a member, who reads the numbers alone. */
  readonly onOpen?: ((cell: OpenedCell | null) => void) | undefined
}

/** What one judge got right at one test. */
export const MarkCell = ({ test, judge, opened, onOpen }: CellProps) => {
  const mark = test.marks.get(judge.model)
  if (mark === undefined) return <span className="mark quiet type-label">Not measured</span>
  const caution = cautionWords(mark)
  const said = (
    <>
      {test.measure === 'ten' ? <Tens mark={mark} /> : null}
      <span className="mark-words" data-sure={mark.sure}>
        {markWords(mark, test.measure)}
      </span>
      {caution === '' ? null : <span className="mark-caution type-label quiet">{caution}</span>}
    </>
  )
  if (onOpen === undefined) return <span className="mark">{said}</span>
  const isOpen = opened?.test === test.id && opened.judge === judge.model
  return (
    <button
      type="button"
      className="mark"
      aria-expanded={isOpen}
      onClick={() => onOpen(isOpen ? null : { test: test.id, judge: judge.model })}
    >
      {said}
      <span className="visually-hidden">: hear the cases</span>
    </button>
  )
}
