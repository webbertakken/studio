/**
 * What the whole page knows of reports: whether the form is open and on what, how many answers wait to be read, and what
 * waits on this device. It lives beside the router, so that a page that broke can still be reported.
 */
import { signedIn } from '../../../client/session'
import type { ReportKind } from '../../../shared/reports/reportsApi'
import { telemetry } from '../../../shared/telemetry'
import { createOutbox } from './outbox'
import { reportsClient } from './reportsClient'
import { createStore } from './store'

export const reportForm = createStore<{ readonly isOpen: boolean; readonly kind: ReportKind }>({
  isOpen: false,
  kind: 'bug',
})

export const openReport = (kind: ReportKind = 'bug'): void => reportForm.set({ isOpen: true, kind })
export const closeReport = (): void => reportForm.set({ ...reportForm.get(), isOpen: false })

/** How many reports were sent from this page, for a list that shows them. */
export const sentHere = createStore(0)

/** How many answers this member did not read yet. */
export const reportNews = createStore(0)

export const readNews = async (): Promise<void> => {
  const answer = await reportsClient.news()
  if (answer.ok) reportNews.set(answer.value.news)
}

export const outbox = createOutbox(reportsClient.send)

/** How often what waits on this device is tried again while the page is open. */
const TRY_AGAIN_MS = 60_000

const flush = async (): Promise<void> => {
  try {
    const me = await signedIn.me()
    if (me) await outbox.flush(me.id)
  } catch (error) {
    telemetry.transient('reports', 'what waits on this device waits on', { error })
  }
}

/** Sends what waited here for whoever is signed in, now and whenever it may go through. */
export const keepSending = (page: Window): void => {
  page.addEventListener('online', () => void flush())
  page.setInterval(() => {
    if (outbox.waiting() > 0) void flush()
  }, TRY_AGAIN_MS)
  void flush()
}
