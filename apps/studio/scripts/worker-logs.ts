/**
 * Prints what production's machines warned of, the same lines counted together:
 * `yarn workspace @studio/app worker-logs [--since 2026-12-26T12:30] [--level info] [--text "reading song"]`.
 */
import { openProduction } from './productionDatabase.ts'
import { type LogLines, logReport, logSearchOf, logSearchQuery } from './workerLogReport.ts'

const search = logSearchOf(process.argv.slice(2), new Date())
const read = await openProduction()
const { sql, params } = logSearchQuery(search)
process.stdout.write(`${logReport(search, await read<LogLines>(sql, params)).join('\n')}\n`)
