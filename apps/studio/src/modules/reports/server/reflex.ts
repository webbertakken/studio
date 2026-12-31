/**
 * What the studio asks of Reflex, which keeps its reports and answers them (docs/specs/012-reports/reports.md, Reflex).
 * The contract is Reflex's own. Everything is asked with the key of the account's sites, which only the Worker holds.
 */
import { z } from 'zod'
import type { StudioEnv } from '../../../server/env'
import { Json } from '../../../shared/kernel'
import { reportsTold, type ReportsTold, type StarsGiven } from '../../../shared/reports/reportsApi'
import { telemetry } from '../../../shared/telemetry'

/** Reflex answers in milliseconds; a picture on a slow day is given time. */
const PATIENCE_MS = 20_000

const numbered = z.object({ ok: z.literal(true), value: z.object({ number: z.number().int() }) })

type Handed =
  | { readonly number: number }
  /** Why it was not taken; `after` when Reflex says how long to wait. */
  | { readonly refused: string; readonly status: number; readonly after: number | null }

const secondsOf = (header: string | null): number | null => {
  const seconds = Number(header)
  return header !== null && Number.isFinite(seconds) && seconds > 0 ? seconds : null
}

const reflexAt = (project: string, key: string) => {
  const ask = async (path: string, sent?: string): Promise<Response | null> => {
    try {
      return await fetch(`${project}${path}`, {
        ...(sent === undefined ? {} : { method: 'POST', body: sent }),
        headers: { authorization: `Bearer ${key}`, 'content-type': 'application/json' },
        redirect: 'error',
        signal: AbortSignal.timeout(PATIENCE_MS),
      })
    } catch (error) {
      telemetry.transient('reports', 'Reflex could not be reached', { error })
      return null
    }
  }

  /** What is read there, or null when it could not be read, which the log then explains. */
  const read = async (what: string, path: string): Promise<unknown> => {
    const answer = await ask(path)
    if (answer === null) return null
    if (answer.ok) return answer.json().catch(() => null)
    telemetry.degraded('reports', 'Reflex refused a question', { what, status: answer.status })
    return null
  }

  return {
    /** Hands over a report as it was written down. */
    hand: async (whole: string): Promise<Handed> => {
      const answer = await ask('/reports', whole)
      if (answer === null) return { refused: 'not reached', status: 0, after: null }
      const said = await answer.text()
      if (!answer.ok)
        return {
          refused: said.slice(0, 300),
          status: answer.status,
          after: secondsOf(answer.headers.get('retry-after')),
        }
      const taken = numbered.safeParse(Json.parse(said))
      return taken.success
        ? { number: taken.data.value.number }
        : { refused: 'its answer does not read', status: answer.status, after: null }
    },

    reportsOf: async (reporter: string): Promise<ReportsTold | null> => {
      const told = await read('reports', `/reports?of=${encodeURIComponent(reporter)}`)
      if (told === null) return null
      const parsed = reportsTold.safeParse(told)
      if (parsed.success) return parsed.data
      telemetry.incident('reports', 'the reports of Reflex do not read', {
        issues: parsed.error.issues.slice(0, 3),
      })
      return null
    },

    /** How many of their reports were answered since, or null when Reflex does not say. */
    newsOf: async (reporter: string, since: Date): Promise<number | null> => {
      const asked = new URLSearchParams({ of: reporter, since: since.toISOString() })
      const told = await read('news', `/reports/news?${asked.toString()}`)
      return typeof told === 'object' &&
        told !== null &&
        'news' in told &&
        typeof told.news === 'number'
        ? told.news
        : null
    },

    star: (reporter: string, number: number, stars: StarsGiven): Promise<Response | null> =>
      ask(`/reports/${number}/stars`, JSON.stringify({ of: reporter, ...stars })),

    /** The picture of a report, or of one of its answers. */
    picture: (reporter: string, number: number, nth: number | null): Promise<Response | null> =>
      ask(
        `/reports/${number}/${nth === null ? '' : `answers/${nth}/`}picture?of=${encodeURIComponent(reporter)}`,
      ),

    /** Tells which release runs, so that the answers that wait for it go out. */
    tellRelease: async (version: string): Promise<boolean> => {
      const answer = await ask(
        '',
        JSON.stringify({ place: 'server', version, by: 'person', runs: 1 }),
      )
      if (answer === null) return false
      if (answer.ok) return true
      telemetry.degraded('reports', 'Reflex did not take a release', {
        version,
        status: answer.status,
      })
      return false
    },
  }
}

export type Reflex = ReturnType<typeof reflexAt>

/** Reflex for this studio, or null where it is not configured: a report then waits in the studio. */
export const reflexOf = ({
  REFLEX_PROJECT,
  REFLEX_SITE_KEY,
}: Pick<StudioEnv, 'REFLEX_PROJECT' | 'REFLEX_SITE_KEY'>): Reflex | null =>
  REFLEX_PROJECT && REFLEX_SITE_KEY ? reflexAt(REFLEX_PROJECT, REFLEX_SITE_KEY) : null
