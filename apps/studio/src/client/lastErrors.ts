/**
 * The last things that went wrong on this page (docs/specs/012-reports/reports.md, What goes along): errors that nobody
 * caught, what the page logged as wrong, and every call to the studio that it refused or never got. They stay on the page
 * until somebody sends a report.
 */
import { isObjectLike, messageOf } from '../shared/kernel'
import { type ErrorSaid, REPORT_LIMITS } from '../shared/reports/reportsApi'
import { setTelemetrySink, type TelemetrySink } from '../shared/telemetry'
import { tellableAddress, withoutSecrets } from './withoutSecrets'

/** Browsers say this of a page that is well: one drew its boxes in two steps. */
const HARMLESS = /^ResizeObserver loop/

/** Where an error came from says more than its words; the whole way there says no more than its start. */
const LINES_OF_STACK = 5

const described = (error: unknown): string => {
  if (!(error instanceof Error)) return messageOf(error)
  const said = `${error.name}: ${error.message}`
  const [first = '', ...rest] = (error.stack ?? '').split('\n')
  const way = (first.includes(error.message) ? rest : [first, ...rest]).slice(0, LINES_OF_STACK)
  return [said, ...way.map((line) => line.trim())].filter(Boolean).join('\n')
}

export const createLastErrors = (now: () => Date = () => new Date()) => {
  let last: readonly ErrorSaid[] = []

  const say = (words: string): void => {
    const said = withoutSecrets(words).slice(0, REPORT_LIMITS.said)
    last = [...last, { at: now().toISOString(), said }].slice(-REPORT_LIMITS.errors)
  }

  return {
    /** The last ones, the newest at the end. */
    all: () => last,
    say,

    /** Hears what nobody caught. */
    listen: (page: Pick<Window, 'addEventListener'>): void => {
      page.addEventListener('error', ({ error, message }) => {
        if (!HARMLESS.test(message)) say(`Uncaught ${described(error ?? message)}`)
      })
      page.addEventListener('unhandledrejection', ({ reason }) =>
        say(`Unhandled ${described(reason)}`),
      )
    },

    /** The log of the page, which hears of every fault that was caught. */
    sink:
      (next: TelemetrySink): TelemetrySink =>
      (entry) => {
        if (entry.channel === 'incident' || entry.channel === 'degraded') {
          const cause = entry.error ?? entry.fields?.['error']
          const why = cause === undefined ? '' : `: ${described(cause)}`
          say(`[${entry.scope}] ${entry.message}${why}`)
        }
        next(entry)
      },

    /** `fetch` as it was, with every call noted that was refused or never came back. */
    watched:
      (ask: typeof fetch, origin: string): typeof fetch =>
      async (input, init) => {
        const url = input instanceof Request ? input.url : String(input)
        const method = init?.method ?? (input instanceof Request ? input.method : 'GET')
        const call = `${method.toUpperCase()} ${tellableAddress(url, origin)}`
        try {
          const answer = await ask(input, init)
          if (!answer.ok) {
            const said: unknown = await answer
              .clone()
              .json()
              .catch(() => null)
            const why =
              isObjectLike(said) && 'error' in said && typeof said.error === 'string'
                ? `: ${said.error}`
                : ''
            say(`${call} answered ${answer.status}${why}`)
          }
          return answer
        } catch (error) {
          const isLeft = init?.signal?.aborted === true
          if (!isLeft) say(`${call} never came back: ${messageOf(error)}`)
          throw error
        }
      },
  }
}

export type LastErrors = ReturnType<typeof createLastErrors>

export const lastErrors = createLastErrors()

/** Starts to note what goes wrong, before the page draws anything. */
export const keepLastErrors = (page: Window & typeof globalThis): void => {
  lastErrors.listen(page)
  const next = setTelemetrySink((entry) => sink(entry))
  const sink = lastErrors.sink(next)
  page.fetch = lastErrors.watched(page.fetch.bind(page), page.location.origin)
}
