import type { RunState } from '../../../design/controls'
import type { ReportKind, SeenReport, Stands } from '../../../shared/reports/reportsApi'

/** The words of a report, one set for each kind (docs/specs/012-reports/reports.md, The form). */
export const KIND_WORDS: Readonly<
  Record<
    ReportKind,
    { readonly open: string; readonly ask: string; readonly send: string; readonly name: string }
  >
> = {
  bug: {
    open: 'Report a bug',
    ask: 'What went wrong?',
    send: 'Send report',
    name: 'Bug',
  },
  idea: {
    open: 'Suggest an improvement',
    ask: 'What could be better?',
    send: 'Send idea',
    name: 'Idea',
  },
}

/** How a report stands, as its reporter reads it. */
export const standsInWords = ({
  stands,
  kind,
}: Pick<SeenReport, 'stands' | 'kind'>): { readonly state: RunState; readonly words: string } => {
  const all: Readonly<Record<Stands, { readonly state: RunState; readonly words: string }>> = {
    saved: { state: 'waiting', words: 'Saved' },
    received: { state: 'waiting', words: 'Received' },
    looking: { state: 'running', words: 'Being looked at' },
    done: { state: 'done', words: kind === 'bug' ? 'Fixed' : 'Built' },
    declined: { state: 'failed', words: 'Will not be done' },
    back: { state: 'waiting', words: 'Open again' },
  }
  return all[stands]
}
