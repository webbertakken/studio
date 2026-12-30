// The cases behind a number, for the owner: each with what the judge made of it, and its takes once it is opened.
import { useEffect, useState } from 'react'
import type { ApiResult } from '../../../../client/api'
import { Chip, Pill } from '../../../../design/controls'
import type { BenchCases, BenchedJudge } from '../../../../shared/listening/judgeBenchmark'
import type { JudgeSubject } from '../../../../shared/types/audioJudge'
import type { ReadCases } from './benchmarksApi'
import { outcomeOf, titlesOf } from './caseWords'
import { OneCase } from './OneCase'
import { shortName, testWords } from './words'

type CasesProps = {
  readonly subject: JudgeSubject
  readonly test: string
  /** The judge whose number was opened. */
  readonly judge: BenchedJudge
  readonly judges: readonly BenchedJudge[]
  readonly read: ReadCases
}

/** So many stand at once. */
const SHOWN = 8

const List = ({ test, judge, judges, found }: CasesProps & { readonly found: BenchCases }) => {
  const [isOnlyWrong, setOnlyWrong] = useState(false)
  const [shown, setShown] = useState(SHOWN)
  const [opened, setOpened] = useState<string | null>(null)
  const titles = titlesOf(found.briefs)
  const heard = found.cases.flatMap((one) => {
    const outcome = outcomeOf(one, judge.model)
    return outcome === null ? [] : [{ one, outcome }]
  })
  const wrong = heard.filter(({ outcome }) => !outcome.isRight)
  const listed = isOnlyWrong ? wrong : heard
  const inOrder = [judge, ...judges.filter((other) => other !== judge)]
  const show = (onlyWrong: boolean) => {
    setOnlyWrong(onlyWrong)
    setShown(SHOWN)
  }
  return (
    <>
      <div className="toolbar">
        <Chip aria-pressed={!isOnlyWrong} onClick={() => show(false)}>
          All {heard.length}
        </Chip>
        <Chip aria-pressed={isOnlyWrong} onClick={() => show(true)}>
          Where it was wrong {wrong.length}
        </Chip>
      </div>
      {listed.length === 0 ? <p className="empty-line">It was wrong in none of them.</p> : null}
      <ul className="case-list">
        {listed.slice(0, shown).map(({ one, outcome }) => {
          const isOpen = opened === one.id
          return (
            <li key={one.id}>
              <button
                type="button"
                className="case-row"
                aria-expanded={isOpen}
                onClick={() => setOpened(isOpen ? null : one.id)}
              >
                <span className="case-title">
                  {titles.get(one.takes[0]?.brief ?? '') ?? one.brief}
                </span>
                <span className="state-word" data-state={outcome.isRight ? 'done' : 'waiting'}>
                  <span className="state-mark" aria-hidden="true" />
                  {outcome.words}
                </span>
              </button>
              {isOpen ? (
                <OneCase
                  one={one}
                  test={test}
                  briefs={found.briefs}
                  titles={titles}
                  judges={inOrder.filter(({ model }) => one.said.some(({ by }) => by === model))}
                />
              ) : null}
            </li>
          )
        })}
      </ul>
      {listed.length > shown ? (
        <Pill variant="quiet" onClick={() => setShown(listed.length)}>
          Show {listed.length - shown} more
        </Pill>
      ) : null}
    </>
  )
}

export const Cases = (props: CasesProps) => {
  const { subject, test, judge, read } = props
  const [found, setFound] = useState<ApiResult<BenchCases> | null>(null)
  const named = `${subject}-${test}`
  useEffect(() => {
    let isLeft = false
    const fetchCases = async () => {
      const answer = await read(named)
      if (!isLeft) setFound(answer)
    }
    void fetchCases()
    return () => {
      isLeft = true
    }
  }, [read, named])
  const fetchAgain = async () => {
    setFound(null)
    setFound(await read(named))
  }
  const { name } = testWords(test, subject)
  return (
    <section className="cases" aria-label={`${name}: what ${shortName(judge)} made of each case`}>
      {found === null ? <p className="empty-line">Fetching the cases…</p> : null}
      {found?.ok === false ? (
        <p className="row-refusal" role="alert">
          {found.error.error}{' '}
          <Pill variant="quiet" onClick={() => void fetchAgain()}>
            Try again
          </Pill>
        </p>
      ) : null}
      {found?.ok === true ? <List key={judge.model} {...props} found={found.value} /> : null}
    </section>
  )
}
