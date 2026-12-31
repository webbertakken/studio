/** What a member reported, how each stands and what came back (docs/specs/012-reports/reports.md, My reports). */
import { Bug, ChevronDown, Lightbulb, Medal } from 'lucide-react'
import { type ReactNode, useEffect, useId, useState, useSyncExternalStore } from 'react'
import { ago, useNow } from '../../../client/time'
import { Pill, StateWord } from '../../../design/controls'
import { Ladder, pointsInWords } from '../../../shared/reports/ladder'
import type { Points, SeenReport, SeenReports } from '../../../shared/reports/reportsApi'
import { openReport, outbox, reportNews } from './reporting'
import type { ReportsClient } from './reportsClient'
import { KIND_WORDS, standsInWords } from './reportWords'
import { Stars } from './Stars'

/** How many stand on the page before more are asked for. */
const AT_ONCE = 20

const dayWords = new Intl.DateTimeFormat('en-GB', { dateStyle: 'long', timeStyle: 'short' })

const Moment = ({ at, now }: { at: string; now: Date }) => (
  <time className="type-label quiet" dateTime={at} title={dayWords.format(new Date(at))}>
    {ago(at, now)}
  </time>
)

/** What one report earned: a medal is one report's, never a sum's. */
const Earned = ({ points }: { points: number }) => {
  const medal = Ladder.medalOf(points)
  if (medal === null) return null
  return (
    <span className="report-medal" data-medal={medal}>
      <Medal aria-hidden="true" />
      <span>{pointsInWords(points)}</span>
    </span>
  )
}

const pointsOfKinds = ({ all, bug, idea }: Points): string => {
  const sum = pointsInWords(all)
  if (idea === 0) return `${sum} for bugs`
  return bug === 0 ? `${sum} for ideas` : `${sum}: ${bug} for bugs, ${idea} for ideas`
}

const Score = ({ points }: { points: Points }) => {
  const [reached, next] = [Ladder.reached(points.all), Ladder.next(points.all)]
  const from = reached?.points ?? 0
  return (
    <section className="reports-score" aria-label="Your points">
      <p>
        {reached ? <strong className="type-title">{reached.name}</strong> : null}{' '}
        <span className="quiet">
          {points.all === 0
            ? 'A bug that is fixed and an idea that is built earn one to three points.'
            : pointsOfKinds(points)}
        </span>
      </p>
      {next ? (
        <div className="reports-next">
          <progress
            max={next.points - from}
            value={points.all - from}
            aria-label={`On the way to ${next.name}`}
          />
          <span className="type-label quiet">
            {pointsInWords(next.points - points.all)} to {next.name}
          </span>
        </div>
      ) : null}
    </section>
  )
}

const Kept = ({ src, alt, isSmall }: { src: string; alt: string; isSmall?: boolean }) => {
  const [isGone, setGone] = useState(false)
  if (isGone) return <p className="quiet type-label">This picture could not be shown.</p>
  return (
    <a className="report-kept" data-small={isSmall} href={src} target="_blank" rel="noreferrer">
      <img src={src} alt={alt} loading="lazy" onError={() => setGone(true)} />
      <span className="visually-hidden">(opens in a new tab)</span>
    </a>
  )
}

const Event = ({
  title,
  at,
  now,
  isOpen = false,
  children,
}: {
  title: string
  at?: string
  now: Date
  /** It did not happen yet. */
  isOpen?: boolean
  children?: ReactNode
}) => (
  <li className="report-event" data-open={isOpen || undefined}>
    <p className="report-event-head">
      <strong>{title}</strong> {at === undefined ? null : <Moment at={at} now={now} />}
    </p>
    {children}
  </li>
)

type RowProps = {
  readonly report: SeenReport
  readonly client: Pick<ReportsClient, 'star' | 'pictureUrl'>
  readonly now: Date
  readonly isNew: boolean
  readonly onChanged: () => void
}

/** What happened to a report, the oldest first. */
const History = ({ report, client, now, onChanged }: Omit<RowProps, 'isNew'>) => {
  const { number, answers, stands, stars } = report
  const isWaiting = answers.length === 0
  return (
    <ol className="report-history" aria-label="What happened">
      <Event title="You reported it" at={report.at} now={now}>
        <p className="report-said">{report.details ?? 'You gave no more than the title.'}</p>
        {number !== null && report.hasPicture ? (
          <Kept src={client.pictureUrl(number)} alt="The page as you saw it" isSmall />
        ) : null}
      </Event>
      {isWaiting ? (
        <Event title={standsInWords(report).words} now={now} isOpen>
          <p className="quiet">
            {stands === 'saved'
              ? 'It is safe in the studio, and goes on its way within minutes.'
              : stands === 'looking'
                ? 'Somebody is at it. The answer comes once it can be seen here.'
                : 'Nobody looked at it yet. You read the answer here.'}
          </p>
        </Event>
      ) : null}
      {answers.map((answer, index) => (
        <Event
          key={answer.at}
          title={`${answer.by} answered${index > 0 ? ' again' : ''}`}
          at={answer.at}
          now={now}
        >
          <p className="report-said">{answer.words}</p>
          {number !== null && answer.hasPicture ? (
            <figure className="report-after">
              <figcaption className="type-label quiet">How it looks now</figcaption>
              <Kept src={client.pictureUrl(number, index + 1)} alt="How it looks now" />
            </figure>
          ) : null}
        </Event>
      ))}
      {number === null || isWaiting ? null : (
        <Event
          title={stars ? 'You rated the answer' : 'How well did this answer do?'}
          {...(stars && { at: stars.at })}
          now={now}
          isOpen={stars === null}
        >
          <Stars
            // A newer answer is a new question.
            key={answers.length}
            stars={stars}
            onGive={async (given) => {
              const answer = await client.star(number, given)
              if (answer.ok) onChanged()
              return answer.ok
            }}
          />
        </Event>
      )}
      {stands === 'back' ? (
        <Event title="Open again" now={now} isOpen>
          <p className="quiet">Your words are read, and an answer follows here.</p>
        </Event>
      ) : null}
    </ol>
  )
}

const ReportRow = ({ report, isNew, ...rest }: RowProps) => {
  const [isOpen, setOpen] = useState(isNew)
  const id = useId()
  const { state, words } = standsInWords(report)
  const Icon = report.kind === 'bug' ? Bug : Lightbulb
  const isUnrated = report.answers.length > 0 && report.stars === null
  return (
    <li className="report-row">
      <h2>
        <button
          type="button"
          className="report-summary"
          aria-expanded={isOpen}
          aria-controls={id}
          onClick={() => setOpen(!isOpen)}
        >
          <Icon className="report-kind" aria-hidden="true" />
          <span className="visually-hidden">{KIND_WORDS[report.kind].name}:</span>
          <span className="row-text">
            <span className="report-title">{report.title}</span>
            <span className="report-meta type-label">
              <StateWord state={state}>{words}</StateWord>
              <Moment at={report.changed} now={rest.now} />
              {isNew ? <span className="report-new">New answer</span> : null}
              {isUnrated && !isNew ? <span className="quiet">Not rated yet</span> : null}
            </span>
          </span>
          <Earned points={report.points} />
          <ChevronDown className="report-turn" aria-hidden="true" />
        </button>
      </h2>
      <div id={id} hidden={!isOpen}>
        {isOpen ? <History report={report} {...rest} /> : null}
      </div>
    </li>
  )
}

const Actions = () => (
  <div className="row-actions">
    <Pill icon={Bug} aria-haspopup="dialog" onClick={() => openReport('bug')}>
      {KIND_WORDS.bug.open}
    </Pill>
    <Pill icon={Lightbulb} aria-haspopup="dialog" onClick={() => openReport('idea')}>
      {KIND_WORDS.idea.open}
    </Pill>
  </div>
)

type Props = {
  readonly seen: SeenReports
  readonly client: Pick<ReportsClient, 'star' | 'pictureUrl' | 'read'>
  readonly onChanged: () => void
  readonly now?: Date
}

const newIn = ({ reports }: SeenReports) => reports.filter(({ isNew }) => isNew).map(({ id }) => id)

export const MyReports = ({ seen, client, onChanged, now: givenNow }: Props) => {
  const now = useNow(givenNow)
  const { reports, points, isWhole, asOf } = seen
  const [shown, setShown] = useState(AT_ONCE)
  const onDevice = useSyncExternalStore(outbox.subscribe, outbox.waiting)
  // What was new as the page opened stays marked while it is open, though it is read by then.
  const [marked, setMarked] = useState<ReadonlySet<string>>(() => new Set(newIn(seen)))
  const fresh = newIn(seen).filter((id) => !marked.has(id))
  if (fresh.length > 0) setMarked(new Set([...marked, ...fresh]))

  const hasNews = newIn(seen).length > 0
  useEffect(() => {
    if (!hasNews) return
    const read = async () => {
      const answer = await client.read(asOf)
      if (answer.ok) reportNews.set(0)
    }
    void read()
  }, [hasNews, asOf, client])

  const left = reports.length - shown
  return (
    <div className="reports">
      {onDevice > 0 ? (
        <p className="reports-note">
          {onDevice === 1 ? 'One report waits' : `${onDevice} reports wait`} on this device, and
          goes out by itself once the studio takes it.
        </p>
      ) : null}
      {isWhole ? null : (
        <p className="reports-note">
          What became of your reports could not be read just now. This page tries again by itself.
        </p>
      )}
      {reports.length > 0 ? (
        <>
          <div className="reports-top">
            {isWhole ? <Score points={points} /> : null}
            <Actions />
          </div>
          <ol className="reports-list" aria-label="Your reports">
            {reports.slice(0, shown).map((report) => (
              <ReportRow
                key={report.id}
                report={report}
                client={client}
                now={now}
                isNew={marked.has(report.id)}
                onChanged={onChanged}
              />
            ))}
          </ol>
          {left > 0 ? (
            <Pill onClick={() => setShown(shown + AT_ONCE)}>
              Show {Math.min(left, AT_ONCE)} more
            </Pill>
          ) : null}
        </>
      ) : isWhole ? (
        <div className="empty">
          <p>
            You reported nothing yet. When something is wrong or could be better, say so: here you
            see what becomes of it.
          </p>
          <Actions />
        </div>
      ) : null}
    </div>
  )
}
