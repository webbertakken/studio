/**
 * The data split from the minis studio (docs/specs/002-project-scope/scope.md, Migration from minis studio): the
 * generic modules' tables copy row for row from the minis studio's D1 into this studio's. The game tools' tables,
 * music, sound effects, music prompts and the audit log stay in minis. Rows are written as SQL literals, so the same
 * file loads into a local copy (the dry run) and into production (`wrangler d1 execute --file`).
 */
import { createHash } from 'node:crypto'

/** A table that moves, how its rows are ordered (its key), which columns name a minis member, and which rows. */
export type MovingTable = {
  readonly name: string
  readonly orderBy: string
  readonly memberColumns: ReadonlyArray<string>
  /** Only these rows move (a window), or every row when absent. */
  readonly where?: string
}

/** How many days of worker logs move: the rest stays in minis as history. */
export const WORKER_LOG_DAYS = 7

/** The tables that move, parents before children. */
export const MOVING_TABLES: ReadonlyArray<MovingTable> = [
  { name: 'studioModels', orderBy: 'id', memberColumns: [] },
  { name: 'studioTaskProfiles', orderBy: 'id', memberColumns: [] },
  { name: 'studioModelRoleDefaults', orderBy: 'rowid', memberColumns: [] },
  { name: 'studioModelRoleOverrides', orderBy: 'rowid', memberColumns: [] },
  { name: 'studioHostedProviders', orderBy: 'provider', memberColumns: [] },
  { name: 'studioHostedCalls', orderBy: 'rowid', memberColumns: [] },
  { name: 'studioWorkers', orderBy: 'rowid', memberColumns: [] },
  { name: 'workerRegistrationRequests', orderBy: 'rowid', memberColumns: ['decidedBy'] },
  { name: 'studioWorkerContributions', orderBy: 'rowid', memberColumns: [] },
  { name: 'graphicsJobs', orderBy: 'rowid', memberColumns: [] },
  { name: 'brainstorms', orderBy: 'rowid', memberColumns: ['uid'] },
  { name: 'brainstormQueries', orderBy: 'rowid', memberColumns: ['uid'] },
  { name: 'brainstormIdeas', orderBy: 'rowid', memberColumns: ['uid'] },
  { name: 'brainstormPictures', orderBy: 'rowid', memberColumns: ['uid'] },
  { name: 'brainstormPins', orderBy: 'rowid', memberColumns: ['uid'] },
  { name: 'brainstormSaved', orderBy: 'rowid', memberColumns: ['uid'] },
  { name: 'brainstormWordCalls', orderBy: 'rowid', memberColumns: [] },
  { name: 'studioPlaygroundImages', orderBy: 'rowid', memberColumns: ['uid'] },
  { name: 'studioPlaygroundMeshes', orderBy: 'rowid', memberColumns: ['uid'] },
  { name: 'studioPlaygroundMessages', orderBy: 'rowid', memberColumns: ['uid'] },
  { name: 'studioPlaygroundSvgs', orderBy: 'rowid', memberColumns: ['uid'] },
  { name: 'studioFavourites', orderBy: 'rowid', memberColumns: ['uid'] },
  { name: 'studioAgentTokens', orderBy: 'rowid', memberColumns: ['uid', 'revokedBy'] },
  { name: 'studioAgentLogins', orderBy: 'rowid', memberColumns: ['uid'] },
  {
    name: 'workerLogs',
    orderBy: 'rowid',
    memberColumns: [],
    where: `ts >= strftime('%Y-%m-%dT%H:%M:%fZ', 'now', '-${WORKER_LOG_DAYS} days')`,
  },
]

export type Row = Readonly<Record<string, unknown>>

/** A value as an SQL literal; anything but text, a number, a boolean or null is refused. */
export const sqlLiteral = (value: unknown): string => {
  if (value === null || value === undefined) return 'NULL'
  if (typeof value === 'number') {
    if (!Number.isFinite(value)) throw new Error(`not a finite number: ${value}`)
    return String(value)
  }
  if (typeof value === 'boolean') return value ? '1' : '0'
  if (typeof value === 'string') return `'${value.replaceAll("'", "''")}'`
  throw new Error(`no SQL literal for a ${typeof value}`)
}

/** A value as SQLite binds it: booleans as 0 and 1, like the literals. */
export const sqlValueOf = (value: unknown): string | number | null => {
  if (value === null || value === undefined) return null
  if (typeof value === 'boolean') return value ? 1 : 0
  if (typeof value === 'number' || typeof value === 'string') return value
  throw new Error(`no SQL value for a ${typeof value}`)
}

/** A row with every member column's minis uid replaced by its studio member id; an unmapped uid stays as it is. */
export const remapMembers = (
  row: Row,
  table: MovingTable,
  members: ReadonlyMap<string, string>,
): Row => {
  const remapped: Record<string, unknown> = { ...row }
  for (const column of table.memberColumns) {
    const value = row[column]
    if (typeof value === 'string') remapped[column] = members.get(value) ?? value
  }
  return remapped
}

/** D1 refuses a statement over 100 KB (SQLITE_TOOBIG); a row whose literal statement is longer goes with bound values. */
export const MAX_STATEMENT_BYTES = 90_000

/** One row's `INSERT OR REPLACE`, its values written as literals. */
const insertOf = (table: string, columns: ReadonlyArray<string>, row: Row): string =>
  `INSERT OR REPLACE INTO ${table} (${columns.join(', ')}) VALUES (${columns
    .map((column) => sqlLiteral(row[column]))
    .join(', ')});`

/** One `INSERT OR REPLACE` per row: the minis rows win over anything the studio seeded under the same key. */
export const insertsOf = (
  table: string,
  columns: ReadonlyArray<string>,
  rows: ReadonlyArray<Row>,
): string => rows.map((row) => insertOf(table, columns, row)).join('\n')

/** The rows a statement file can carry, and the rows too long for one, which go with bound values. */
export const splitBySize = (
  table: string,
  columns: ReadonlyArray<string>,
  rows: ReadonlyArray<Row>,
): { readonly inFile: ReadonlyArray<Row>; readonly oversized: ReadonlyArray<Row> } => {
  const inFile: Row[] = []
  const oversized: Row[] = []
  for (const row of rows)
    (new TextEncoder().encode(insertOf(table, columns, row)).byteLength > MAX_STATEMENT_BYTES
      ? oversized
      : inFile
    ).push(row)
  return { inFile, oversized }
}

/** The `INSERT OR REPLACE` with one placeholder per column, for a row sent with bound values. */
export const boundInsertOf = (table: string, columns: ReadonlyArray<string>): string =>
  `INSERT OR REPLACE INTO ${table} (${columns.join(', ')}) VALUES (${columns.map(() => '?').join(', ')})`

/** A content hash of rows in their order, over the named columns: the same rows hash the same on both sides. */
export const rowsHash = (columns: ReadonlyArray<string>, rows: ReadonlyArray<Row>): string => {
  const hash = createHash('sha256')
  for (const row of rows)
    hash.update(`${JSON.stringify(columns.map((column) => row[column] ?? null))}\n`)
  return hash.digest('hex')
}

/** The member uids a table's rows name that the map does not, with how often: reported, never guessed. */
export const unmappedMembers = (
  table: MovingTable,
  rows: ReadonlyArray<Row>,
  members: ReadonlyMap<string, string>,
): ReadonlyMap<string, number> => {
  const counts = new Map<string, number>()
  for (const row of rows)
    for (const column of table.memberColumns) {
      const value = row[column]
      if (typeof value === 'string' && value !== '' && !members.has(value))
        counts.set(value, (counts.get(value) ?? 0) + 1)
    }
  return counts
}

/** A `--member old=new` list as a map; a malformed pair is refused. */
export const membersOf = (pairs: ReadonlyArray<string>): ReadonlyMap<string, string> =>
  new Map(
    pairs.map((pair) => {
      const [from, to, ...rest] = pair.split('=')
      if (!from || !to || rest.length > 0) throw new Error(`a member is old=new, not ${pair}`)
      return [from, to] as const
    }),
  )
