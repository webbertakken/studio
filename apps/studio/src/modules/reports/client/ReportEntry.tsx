/** The ways into the form (docs/specs/012-reports/reports.md, Where it opens): one stands on every page, over nothing. */
import { Bug } from 'lucide-react'
import { useEffect } from 'react'
import { useBeat } from '../../../client/useRefresh'
import { DIALOG_ATTRIBUTE } from './facts'
import { openReport, readNews, reportNews } from './reporting'
import { KIND_WORDS } from './reportWords'

const press = () => openReport('bug')

/** At the foot of the rail, as wide as the pages beside it. */
export const RailReport = () => (
  <button type="button" className="nav-link" aria-haspopup="dialog" onClick={press}>
    <Bug className="nav-icon" aria-hidden="true" />
    <span className="nav-label">{KIND_WORDS.bug.open}</span>
  </button>
)

/**
 * In the head of a page on a phone, where there is no rail, and in that of a dialog, which covers the rail. A report tells what
 * `dialog` says, so that is what the dialog is, and never what stands in it.
 */
export const ReportButton = ({ dialog }: { dialog?: string }) => (
  <button
    type="button"
    className="report-button"
    data-where={dialog === undefined ? 'phone' : 'dialog'}
    {...{ [DIALOG_ATTRIBUTE]: dialog }}
    aria-label={KIND_WORDS.bug.open}
    title={KIND_WORDS.bug.open}
    aria-haspopup="dialog"
    onClick={press}
  >
    <Bug aria-hidden="true" />
  </button>
)

const answersInWords = (many: number) => `${many} new ${many === 1 ? 'answer' : 'answers'}`

/** How many answers wait to be read, quietly at the way to them; nothing when there are none. */
export const NewsMark = ({ as }: { as: 'count' | 'dot' }) => {
  const many = reportNews.use()
  if (many === 0) return null
  return (
    <span className={as === 'count' ? 'nav-count' : 'nav-dot'}>
      {as === 'count' ? <span aria-hidden="true">{many}</span> : null}
      <span className="visually-hidden">{answersInWords(many)}</span>
    </span>
  )
}

/** An answer is no emergency: the mark is right within some minutes, and as somebody comes back to the page. */
const NEWS_EVERY_MS = 5 * 60_000

export const KeepNews = () => {
  useEffect(() => void readNews(), [])
  useBeat(readNews, NEWS_EVERY_MS)
  return null
}
