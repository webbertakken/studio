import { useSettle } from '../../../../client/useSettle'
import { Pill } from '../../../../design/controls'
// Models > Benchmarks (audio-judges.md, Benchmark): for each of the two jobs the judges side by side, how sure each number
// is, which one judges and why, and what was left out. A member reads the numbers; the owner opens the cases behind them.
import { BenchmarkReading } from '../../../../shared/listening/benchmarkReading'
import type { BenchedJudge, BenchNumbers } from '../../../../shared/listening/judgeBenchmark'
import type { JudgeSubject } from '../../../../shared/types/audioJudge'
import { JUDGE_SUBJECTS } from '../../../../shared/types/audioJudge'
import type { ChooseJudge, LoadedBenchmark, ReadCases } from './benchmarksApi'
import { Cases } from './Cases'
import { JudgesTable } from './JudgesTable'
import type { OpenedCell } from './MarkCell'
import { Tens } from './Tens'
import { nameInSentence, TASK_WORDS } from './words'
import './benchmarks.css'

export type BenchmarksPlace = {
  readonly subject: JudgeSubject
  readonly opened: OpenedCell | null
}

type BenchmarksProps = LoadedBenchmark & {
  readonly place: BenchmarksPlace
  readonly onMove: (place: BenchmarksPlace) => void
  readonly readCases: ReadCases
  readonly chooseJudge: ChooseJudge
  /** Reads again who judges. */
  readonly onChosen: () => Promise<void>
}

const Subjects = ({ place, onMove }: Pick<BenchmarksProps, 'place' | 'onMove'>) => (
  <div className="segmented" role="radiogroup" aria-label="What is heard">
    {JUDGE_SUBJECTS.map((subject) => (
      <label key={subject} className="segment">
        <input
          type="radio"
          name="benchmark-subject"
          checked={place.subject === subject}
          onChange={() => onMove({ subject, opened: null })}
        />
        <span>{subject === 'sound' ? 'Sounds' : 'Songs'}</span>
      </label>
    ))}
  </div>
)

/** Has the judge that the benchmark chose listen from now on: the owner's press alone, as no agent chooses a judge. */
const SwitchOn = ({
  words,
  choose,
  onChosen,
}: {
  readonly words: string
  readonly choose: () => ReturnType<ChooseJudge>
  readonly onChosen: () => Promise<void>
}) => {
  const { refusal, busy, settle } = useSettle(onChosen)
  return (
    <>
      <Pill variant="primary" disabled={busy} onClick={() => void settle(choose)}>
        {words}
      </Pill>
      {refusal === undefined ? null : <p role="alert">{refusal}</p>}
    </>
  )
}

/** Who judges, and why. The studio's own choice goes before the benchmark's, and says so when they differ. */
const Choice = ({
  numbers,
  subject,
  current,
  switchOn,
}: {
  readonly numbers: BenchNumbers
  readonly subject: JudgeSubject
  readonly current: string | null
  /** Null for who may not choose. */
  readonly switchOn: Pick<BenchmarksProps, 'chooseJudge' | 'onChosen'> | null
}) => {
  const choice = numbers.choices.find(({ role }) => role === `judge_${subject}`)
  const nameOf = (model: string) => {
    const judge = numbers.judges.find((one) => one.model === model)
    return judge === undefined ? model : nameInSentence(judge)
  }
  const songs = TASK_WORDS[subject]
  return (
    <section className="bench-choice">
      <h2 className="type-headline">
        {current === null
          ? choice === undefined
            ? `No judge is chosen for ${songs} yet`
            : `For ${songs} the benchmark chose ${nameOf(choice.model)}`
          : `The studio listens to ${songs} with ${nameOf(current)}`}
      </h2>
      {choice === undefined ? null : (
        <>
          {current === null ? <p>It is not switched on yet: nobody judges {songs} now.</p> : null}
          {current !== null && current !== choice.model ? (
            <p>The benchmark chose {nameOf(choice.model)} instead.</p>
          ) : null}
          <p>{choice.why}</p>
          {switchOn === null || current === choice.model ? null : (
            <SwitchOn
              key={subject}
              words={`Let ${current === null ? 'it' : nameOf(choice.model)} listen to ${songs}`}
              choose={() => switchOn.chooseJudge(subject, choice.model)}
              onChosen={switchOn.onChosen}
            />
          )}
        </>
      )}
    </section>
  )
}

const Key = () => (
  <ul className="bench-key" aria-label="How to read the dots">
    <li>
      <Tens mark={{ low: 6, high: 8, sure: 'sure' }} />
      <span>
        <strong>6 to 8 right of 10.</strong> Six for certain, and perhaps two more.
      </span>
    </li>
    <li>
      <Tens mark={{ low: 6, high: 9, sure: 'part' }} />
      <span>
        <strong>Heard a part.</strong> Better than a coin on the few it heard, so nothing is
        certain.
      </span>
    </li>
    <li>
      <Tens mark={{ low: 5, high: 7, sure: 'luck' }} />
      <span>
        <strong>May be luck.</strong> A coin gets 5 of 10, so this proves nothing.
      </span>
    </li>
  </ul>
)

/** What was never run, those for the same reason together. */
const LeftOut = ({ judges }: { readonly judges: readonly BenchedJudge[] }) => {
  const byReason = Map.groupBy(
    judges.filter(({ state }) => state === 'dropped'),
    ({ note }) => note ?? 'No reason was given.',
  )
  if (byReason.size === 0) return null
  return (
    <section>
      <h2 className="type-title">Left out, and why</h2>
      <dl className="bench-out">
        {[...byReason].map(([reason, own]) => (
          <div key={reason}>
            <dt>
              {own
                .map(({ label, licences: [licence] }) =>
                  licence === undefined
                    ? label
                    : `${label} (${licence.name === 'none' ? 'no licence at all' : licence.name})`,
                )
                .join(', ')}
            </dt>
            <dd className="quiet">{reason}</dd>
          </div>
        ))}
      </dl>
    </section>
  )
}

const Limits = ({ limits, gaps }: Pick<BenchNumbers, 'limits' | 'gaps'>) => (
  <section>
    <h2 className="type-title">What this cannot tell</h2>
    <ul className="bench-limits">
      {limits.map((one) => (
        <li key={one}>{one}</li>
      ))}
    </ul>
    {gaps.length === 0 ? null : (
      <>
        <h3 className="type-label quiet">Not measured yet</h3>
        <ul className="bench-limits quiet">
          {gaps.map((one) => (
            <li key={one}>{one}</li>
          ))}
        </ul>
      </>
    )}
  </section>
)

export const Benchmarks = ({
  numbers,
  opensCases,
  defaults,
  place,
  onMove,
  readCases,
  chooseJudge,
  onChosen,
}: BenchmarksProps) => {
  if (numbers === null)
    return (
      <p className="empty-line">
        No benchmark was brought in yet. The owner’s agent does that with{' '}
        <code>yarn studio benchmark push</code>.
      </p>
    )
  const { subject, opened } = place
  const current = defaults[subject]
  const chosen =
    current ?? numbers.choices.find(({ role }) => role === `judge_${subject}`)?.model ?? null
  const judges = BenchmarkReading.judgesOf(numbers, subject, chosen)
  const openedJudge = judges.find(({ model }) => model === opened?.judge)
  return (
    <div className="benchmarks">
      <Subjects place={place} onMove={onMove} />
      <Choice
        numbers={numbers}
        subject={subject}
        current={current}
        switchOn={opensCases ? { chooseJudge, onChosen } : null}
      />
      <div className="bench-reading">
        <Key />
        <p className="quiet type-label">Each judge is weighed the way that suits it best.</p>
      </div>
      <JudgesTable
        subject={subject}
        tests={BenchmarkReading.testsOf(numbers, subject)}
        judges={judges}
        chosen={{
          model: chosen,
          words: current === null ? 'The benchmark’s choice' : 'The studio’s choice',
        }}
        opened={opened}
        onOpen={opensCases ? (cell) => onMove({ subject, opened: cell }) : undefined}
        cases={
          opensCases && opened !== null && openedJudge !== undefined ? (
            <Cases
              key={`${subject} ${opened.test}`}
              subject={subject}
              test={opened.test}
              judge={openedJudge}
              judges={judges}
              read={readCases}
            />
          ) : null
        }
      />
      <div className="bench-foot">
        <Limits {...numbers} />
        <LeftOut judges={numbers.judges} />
      </div>
    </div>
  )
}
