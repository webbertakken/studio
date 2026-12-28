/**
 * What the machines logged, the same lines counted together (docs/instructions/mending-failures.md). `workerLogs` is
 * never cleared and is indexed by machine, so a search by time alone reads every line, and D1 refuses the queue's
 * queries meanwhile; this one asks machine by machine.
 */
import { parseArgs } from 'node:util'
import { causeOf } from './failureReport.ts'

const LEVELS = ['debug', 'info', 'warn', 'error'] as const
const DAY_MS = 86_400_000
const USUAL_DAYS = 3
/** A busy day is 35,000 lines; a week of those still reads in about a second. Safe range 1 to 14. */
const MOST_DAYS = 7

export type LogSearch = {
  readonly since: string
  readonly levels: readonly string[]
  /** Words every line has, or empty for any line. */
  readonly text: string
}

/** Lines of one machine that read the same, but for the job they name. */
export type LogLines = {
  /** Null for a machine that was removed. */
  readonly machineName: string | null
  readonly agentVersion: string | null
  readonly level: string
  readonly category: string
  readonly lines: number
  readonly first: string
  readonly latest: string
  /** One of them. */
  readonly example: string
}

export type LogGroup = Omit<LogLines, 'machineName' | 'agentVersion'> & {
  readonly machines: readonly string[]
}

/** A moment as the log writes it; one without a zone is UTC, as every moment in the log is. */
const momentOf = (words: string): string => {
  const zoned = /T.*(?:Z|[+-]\d{2}:\d{2})$/u.test(words) || !words.includes('T')
  const moment = new Date(zoned ? words : `${words}Z`)
  if (Number.isNaN(moment.getTime()))
    throw new Error(`--since takes a moment such as 2026-12-26 or 2026-12-26T12:30, not "${words}"`)
  return moment.toISOString()
}

export const logSearchOf = (args: readonly string[], now: Date): LogSearch => {
  const { values } = parseArgs({
    args: [...args],
    options: {
      since: { type: 'string' },
      level: { type: 'string', default: 'warn' },
      text: { type: 'string', default: '' },
    },
  })
  const daysAgo = (days: number): string => new Date(now.getTime() - days * DAY_MS).toISOString()
  const since = values.since === undefined ? daysAgo(USUAL_DAYS) : momentOf(values.since)
  if (since < daysAgo(MOST_DAYS))
    throw new Error(`--since goes back ${MOST_DAYS} days at most: a longer read holds up the queue`)
  const least = LEVELS.findIndex((level) => level === values.level)
  if (least === -1) throw new Error(`--level is one of ${LEVELS.join(', ')}, not "${values.level}"`)
  return { since, levels: LEVELS.slice(least), text: values.text }
}

export const logSearchQuery = ({
  since,
  levels,
  text,
}: LogSearch): { readonly sql: string; readonly params: readonly string[] } => ({
  // `machine` steps from one id to the next through the index, so a removed machine's lines are found too, and
  // CROSS JOIN keeps SQLite from starting at the log.
  sql: `WITH RECURSIVE machine(id) AS (
      SELECT min(workerId) FROM workerLogs
      UNION ALL
      SELECT (SELECT min(workerId) FROM workerLogs WHERE workerId > machine.id) FROM machine WHERE machine.id IS NOT NULL
    )
    SELECT w.machineName, w.agentVersion, l.level, l.category, count(*) lines, min(l.ts) first, max(l.ts) latest,
      replace(substr(l.message, 1, 300), coalesce(l.jobId, ''), '<id>') example
    FROM machine
      CROSS JOIN workerLogs l ON l.workerId = machine.id AND l.ts >= ?
      LEFT JOIN studioWorkers w ON w.id = machine.id
    WHERE l.level IN (${levels.map(() => '?').join(', ')}) AND (? = '' OR instr(lower(l.message), lower(?)) > 0)
    GROUP BY machine.id, l.level, l.category, example
    ORDER BY latest DESC`,
  params: [since, ...levels, text, text],
})

const machineOf = ({ machineName, agentVersion }: LogLines): string =>
  machineName === null
    ? 'a removed machine'
    : `${machineName} (${agentVersion === null ? 'unknown version' : `now ${agentVersion}`})`

/** The lines that say the same, whatever ids and numbers they name, the most frequent first. */
export const groupLogLines = (found: readonly LogLines[]): LogGroup[] =>
  [
    ...Map.groupBy(found, ({ level, category, example }) =>
      JSON.stringify([level, category, causeOf(example)]),
    ).values(),
  ]
    .flatMap((group): LogGroup[] => {
      const [newest] = group.toSorted((a, b) => b.latest.localeCompare(a.latest))
      if (!newest) return []
      return [
        {
          level: newest.level,
          category: newest.category,
          lines: group.reduce((sum, { lines }) => sum + lines, 0),
          machines: [...new Set(group.map(machineOf))],
          first: group.map(({ first }) => first).toSorted()[0] ?? newest.first,
          latest: newest.latest,
          example: newest.example,
        },
      ]
    })
    .toSorted((a, b) => b.lines - a.lines)

export const logReport = (
  { since, levels, text }: LogSearch,
  found: readonly LogLines[],
): string[] =>
  found.length === 0
    ? [`No ${levels.join(' or ')}${text === '' ? '' : ` with "${text}"`} since ${since}.`]
    : groupLogLines(found).flatMap(
        ({ level, category, lines, machines, first, latest, example }) => [
          `${lines === 1 ? 'once' : `${lines} times`}, ${level} ${category}: ${example.replaceAll(/\s+/gu, ' ')}`,
          `   ${machines.join(', ')}, ${first === latest ? latest : `${first} to ${latest}`}`,
        ],
      )
