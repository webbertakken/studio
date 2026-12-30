// The judges side by side: one a column where there is room, and one under the other where there is not.
import { type ReactNode, useLayoutEffect, useRef, useState } from 'react'
import type { BenchTest } from '../../../../shared/listening/benchmarkReading'
import type { BenchedJudge } from '../../../../shared/listening/judgeBenchmark'
import type { JudgeSubject } from '../../../../shared/types/audioJudge'
import { type CellProps, MarkCell } from './MarkCell'
import { casesWords, memoryWords, shortName, testWords, timeWords } from './words'

export type JudgesTableProps = {
  readonly subject: JudgeSubject
  readonly tests: readonly BenchTest[]
  readonly judges: readonly BenchedJudge[]
  /** The judge whose column stands out, and why it does. */
  readonly chosen: { readonly model: string | null; readonly words: string }
  /** The cases of the number that was opened. */
  readonly cases: ReactNode
} & Pick<CellProps, 'opened' | 'onOpen'>

/** What a column and the names of the tests need, in pixels. */
const COLUMN = 136
const NAMES = 236

const Licences = ({ judge }: { readonly judge: BenchedJudge }) => {
  const once = [...new Map(judge.licences.map((one) => [one.name, one])).values()]
  if (once.length === 0) return <>Not looked up</>
  return (
    <span className="licences">
      {once.map(({ name, source }) => (
        <a key={name} className="text-link" href={source} target="_blank" rel="noreferrer">
          {name}
        </a>
      ))}
    </span>
  )
}

const FACTS = [
  { name: 'Time', of: timeWords },
  { name: 'Memory', of: memoryWords },
  { name: 'Licence', of: (judge: BenchedJudge) => <Licences judge={judge} /> },
] as const satisfies readonly {
  readonly name: string
  readonly of: (judge: BenchedJudge, subject: JudgeSubject) => ReactNode
}[]

const TestName = ({
  test,
  subject,
}: {
  readonly test: BenchTest
  readonly subject: JudgeSubject
}) => {
  const { name, asks } = testWords(test.id, subject)
  return (
    <>
      <span className="type-title">{name}</span>
      <span className="quiet">{asks}</span>
      <span className="quiet type-label">{casesWords(test)}</span>
    </>
  )
}

const heardWords = ({ state }: BenchedJudge): string =>
  state === 'sample' ? 'Heard a part' : state === 'waiting' ? 'Not heard yet' : 'Heard in full'

const Columns = ({ subject, tests, judges, chosen, cases, opened, onOpen }: JudgesTableProps) => (
  <table className="judges">
    <thead>
      <tr>
        <th scope="col">
          <span className="visually-hidden">Test</span>
        </th>
        {judges.map((judge) => (
          <th scope="col" key={judge.model} data-chosen={judge.model === chosen.model}>
            <span className="type-title">{shortName(judge)}</span>
            <span className="type-label quiet">
              {judge.model === chosen.model ? chosen.words : heardWords(judge)}
            </span>
          </th>
        ))}
      </tr>
    </thead>
    {tests.map((test) => (
      <tbody key={test.id}>
        <tr>
          <th scope="row">
            <TestName test={test} subject={subject} />
          </th>
          {judges.map((judge) => (
            <td key={judge.model} data-chosen={judge.model === chosen.model}>
              <MarkCell test={test} judge={judge} opened={opened} onOpen={onOpen} />
            </td>
          ))}
        </tr>
        {opened?.test === test.id ? (
          <tr className="judges-cases">
            <td colSpan={judges.length + 1}>{cases}</td>
          </tr>
        ) : null}
      </tbody>
    ))}
    <tbody className="judges-facts">
      {FACTS.map(({ name, of }) => (
        <tr key={name}>
          <th scope="row">{name}</th>
          {judges.map((judge) => (
            <td key={judge.model} data-chosen={judge.model === chosen.model}>
              {of(judge, subject)}
            </td>
          ))}
        </tr>
      ))}
    </tbody>
  </table>
)

const Stack = ({ subject, tests, judges, chosen, cases, opened, onOpen }: JudgesTableProps) => (
  <div className="judges-stack">
    {tests.map((test) => (
      <section key={test.id} aria-label={testWords(test.id, subject).name}>
        <h3>
          <TestName test={test} subject={subject} />
        </h3>
        <ul>
          {judges.map((judge) => (
            <li key={judge.model} data-chosen={judge.model === chosen.model}>
              <span className="judge-name">{shortName(judge)}</span>
              <MarkCell test={test} judge={judge} opened={opened} onOpen={onOpen} />
            </li>
          ))}
        </ul>
        {opened?.test === test.id ? cases : null}
      </section>
    ))}
    <section aria-label="What each asks of a machine">
      <h3 className="type-title">What each asks of a machine</h3>
      <ul className="judges-asks">
        {judges.map((judge) => (
          <li key={judge.model} data-chosen={judge.model === chosen.model}>
            <span className="judge-name">
              {shortName(judge)}
              {judge.model === chosen.model ? (
                <span className="quiet type-label"> {chosen.words}</span>
              ) : null}
            </span>
            <dl className="facts">
              {FACTS.map(({ name, of }) => (
                <div key={name}>
                  <dt>{name}</dt>
                  <dd>{of(judge, subject)}</dd>
                </div>
              ))}
            </dl>
          </li>
        ))}
      </ul>
    </section>
  </div>
)

/** Whether so many columns fit where the table stands: null until it was measured, which is before the first paint. */
const useRoomFor = (columns: number) => {
  const place = useRef<HTMLDivElement>(null)
  const [fits, setFits] = useState<boolean | null>(null)
  useLayoutEffect(() => {
    const element = place.current
    if (element === null) return undefined
    const measure = () => setFits(element.clientWidth >= NAMES + columns * COLUMN)
    measure()
    if (typeof ResizeObserver === 'undefined') return undefined
    const watcher = new ResizeObserver(measure)
    watcher.observe(element)
    return () => watcher.disconnect()
  }, [columns])
  return { place, fits }
}

export const JudgesTable = (props: JudgesTableProps) => {
  const { place, fits } = useRoomFor(props.judges.length)
  return (
    <div ref={place}>
      {fits === true ? <Columns {...props} /> : null}
      {fits === false ? <Stack {...props} /> : null}
    </div>
  )
}
