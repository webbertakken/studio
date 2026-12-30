// One case, opened: its brief, its takes to hear, where each judge put them, and what it was asked and answered.
import { AudioPlayer } from '../../../../design/audio/AudioPlayer'
import type {
  BenchBrief,
  BenchCase,
  BenchedJudge,
} from '../../../../shared/listening/judgeBenchmark'
import { takeAddress } from './benchmarksApi'
import { ordinal, placesOf, truthOf } from './caseWords'
import { shortName } from './words'

type OneCaseProps = {
  readonly one: BenchCase
  readonly test: string
  readonly briefs: Readonly<Record<string, BenchBrief>>
  readonly titles: ReadonlyMap<string, string>
  /** Those that heard it, the one whose number was opened first. */
  readonly judges: readonly BenchedJudge[]
}

const saidBy = ({ said }: BenchCase, judge: BenchedJudge) =>
  said.find(({ by }) => by === judge.model)

const Takes = ({ one, test, titles, judges }: OneCaseProps) => {
  const isOfWords = new Set(one.takes.map(({ brief }) => brief)).size > 1
  return (
    // A table wider than its place is moved by the keyboard as well.
    // oxlint-disable-next-line jsx-a11y/no-noninteractive-tabindex
    <section className="case-scroll" aria-label="The takes" tabIndex={0}>
      <table className="case-takes">
        <thead>
          <tr>
            <th scope="col">
              <span className="visually-hidden">Take</span>
            </th>
            <th scope="col">{one.truth.kind === 'ratings' ? 'Ten people' : 'What it is'}</th>
            {judges.map((judge) => (
              <th scope="col" key={judge.model}>
                {shortName(judge)}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {one.takes.map(({ take, file, brief }, at) => {
            const truth = truthOf(one.truth, take, test)
            return (
              <tr key={take} data-right={truth?.isRight}>
                <th scope="row">
                  <AudioPlayer src={takeAddress(file)} title={`take ${at + 1}`} compact />
                </th>
                <td>
                  <span>{truth?.words}</span>
                  {isOfWords ? (
                    <span className="case-words quiet type-label">{titles.get(brief)}</span>
                  ) : null}
                </td>
                {judges.map((judge) => {
                  const place = placesOf(saidBy(one, judge)?.scores ?? [])[at]
                  return (
                    <td key={judge.model} data-first={place === 1}>
                      {place === undefined ? '' : ordinal(place)}
                    </td>
                  )
                })}
              </tr>
            )
          })}
        </tbody>
      </table>
    </section>
  )
}

/** Each question, and how sure the judge was of "yes" for each take. */
const Answers = ({
  one,
  briefs,
  judge,
}: Pick<OneCaseProps, 'one' | 'briefs'> & { judge: BenchedJudge }) => {
  const answers = saidBy(one, judge)?.answers ?? []
  const asked = briefs[one.takes[0]?.brief ?? '']?.questions ?? []
  const isOneBrief = new Set(one.takes.map(({ brief }) => brief)).size === 1
  if (answers.length === 0 || asked.length === 0 || !isOneBrief) return null
  return (
    <details className="case-answers">
      <summary className="text-link">
        What {shortName(judge)} was asked, and how sure it was of “yes”
      </summary>
      {/* oxlint-disable-next-line jsx-a11y/no-noninteractive-tabindex */}
      <section className="case-scroll" aria-label="The answers" tabIndex={0}>
        <table>
          <thead>
            <tr>
              <th scope="col">Question</th>
              <th scope="col">Wanted</th>
              {one.takes.map(({ take }, at) => (
                <th scope="col" key={take}>
                  Take {at + 1}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {asked.map(({ id, ask, wants }) => (
              <tr key={id}>
                <th scope="row">{ask}</th>
                <td>{wants}</td>
                {one.takes.map(({ take }, at) => {
                  const yes = answers[at]?.[id]
                  return (
                    <td
                      key={take}
                      data-met={yes !== undefined && (wants === 'yes' ? yes >= 0.5 : yes < 0.5)}
                    >
                      {yes === undefined ? '-' : `${Math.round(yes * 100)}%`}
                    </td>
                  )
                })}
              </tr>
            ))}
          </tbody>
        </table>
      </section>
    </details>
  )
}

export const OneCase = (props: OneCaseProps) => {
  const { one, briefs, judges } = props
  const [judge] = judges
  return (
    <div className="case">
      <p className="case-brief quiet">{one.brief}</p>
      <Takes {...props} />
      {judge === undefined ? null : <Answers one={one} briefs={briefs} judge={judge} />}
    </div>
  )
}
