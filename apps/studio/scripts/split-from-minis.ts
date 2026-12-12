// Copies the generic modules' tables from the minis studio's D1 into this studio's (scripts/splitFromMinis.ts).
// `--dry-run` loads them into a local copy with every migration applied; `--apply` loads production. Both verify
// each table's row count and content hash against the source, and report member uids no `--member old=new` maps.
// Needs CLOUDFLARE_API_TOKEN. Writes its SQL and its report under ~/.local/share/studio-split/<run>/.
import { execFileSync } from 'node:child_process'
import { mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs'
import { homedir } from 'node:os'
import { join, resolve } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import {
  boundInsertOf,
  insertsOf,
  membersOf,
  MOVING_TABLES,
  type MovingTable,
  remapMembers,
  type Row,
  rowsHash,
  splitBySize,
  sqlValueOf,
  unmappedMembers,
} from './splitFromMinis.ts'

const ACCOUNT = '56af47fda5f6c4707d5779c5b1da06f2'
const MINIS_STUDIO_DB = 'cb572901-02b6-49f5-b5e2-f3706a509e2b'
const STUDIO_DB = 'd513ca5a-e4da-4bfd-a109-016294bac307'
const PAGE = 500

const appRoot = resolve(import.meta.dirname, '..')
const args = process.argv.slice(2)
const mode = args.includes('--apply') ? 'apply' : 'dry-run'
const members = membersOf(
  args.flatMap((arg, index) => (arg === '--member' ? [args[index + 1] ?? ''] : [])),
)
const token = process.env.CLOUDFLARE_API_TOKEN
if (!token) throw new Error('CLOUDFLARE_API_TOKEN is not set')

const run = join(
  homedir(),
  '.local/share/studio-split',
  `${new Date().toISOString().replaceAll(':', '-')}-${mode}`,
)
mkdirSync(run, { recursive: true })
const log = (line: string) => {
  process.stdout.write(`${line}\n`)
  writeFileSync(join(run, 'report.txt'), `${line}\n`, { flag: 'a' })
}

const query = async (
  database: string,
  sql: string,
  params: ReadonlyArray<unknown> = [],
): Promise<Row[]> => {
  const response = await fetch(
    `https://api.cloudflare.com/client/v4/accounts/${ACCOUNT}/d1/database/${database}/query`,
    {
      method: 'POST',
      headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
      body: JSON.stringify(params.length > 0 ? { sql, params } : { sql }),
    },
  )
  const body = await response.json<{
    success: boolean
    errors: unknown[]
    result?: Array<{ results: Row[] }>
  }>()
  if (!response.ok || !body.success)
    throw new Error(`D1 ${database} refused ${sql.slice(0, 80)}: ${JSON.stringify(body.errors)}`)
  return body.result?.[0]?.results ?? []
}

const columnsOf = async (table: string) =>
  (await query(MINIS_STUDIO_DB, `PRAGMA table_info(${table})`)).map((column) => String(column.name))

const selectOf = (table: MovingTable, columns: ReadonlyArray<string>, offset: number) =>
  `SELECT ${columns.join(', ')} FROM ${table.name}${table.where ? ` WHERE ${table.where}` : ''} ORDER BY ${table.orderBy} LIMIT ${PAGE} OFFSET ${offset}`

const readAll = async (database: string, table: MovingTable, columns: ReadonlyArray<string>) => {
  const rows: Row[] = []
  for (;;) {
    const page = await query(database, selectOf(table, columns, rows.length))
    rows.push(...page)
    if (page.length < PAGE) return rows
  }
}

/** The local copy: an empty database with every migration of this studio applied, foreign keys on. */
const localCopy = () => {
  const database = new DatabaseSync(join(run, 'dry-run.sqlite'))
  const migrations = join(appRoot, 'migrations')
  for (const file of readdirSync(migrations)
    .filter((name) => name.endsWith('.sql'))
    .toSorted())
    database.exec(readFileSync(join(migrations, file), 'utf8'))
  database.exec('PRAGMA foreign_keys = ON')
  return database
}

const local = mode === 'dry-run' ? localCopy() : null
let failures = 0

for (const [index, table] of MOVING_TABLES.entries()) {
  const columns = await columnsOf(table.name)
  const read = await readAll(MINIS_STUDIO_DB, table, columns)
  for (const [uid, count] of unmappedMembers(table, read, members))
    log(`  ${table.name}: member ${uid} unmapped in ${count} row(s)`)
  const source = read.map((row) => remapMembers(row, table, members))
  const { inFile, oversized } = splitBySize(table.name, columns, source)
  const file = join(run, `${String(index).padStart(2, '0')}-${table.name}.sql`)
  writeFileSync(file, `${insertsOf(table.name, columns, inFile)}\n`)
  if (oversized.length > 0)
    log(`  ${table.name}: ${oversized.length} row(s) too long for a statement go bound`)
  const everyRow = { name: table.name, orderBy: table.orderBy, memberColumns: table.memberColumns }
  let copied: Row[]
  if (local) {
    if (inFile.length > 0) local.exec(readFileSync(file, 'utf8'))
    const bound = local.prepare(boundInsertOf(table.name, columns))
    for (const row of oversized) bound.run(...columns.map((column) => sqlValueOf(row[column])))
    copied = local
      .prepare(`SELECT ${columns.join(', ')} FROM ${table.name} ORDER BY ${table.orderBy}`)
      .all()
  } else {
    if (inFile.length > 0)
      execFileSync(
        'npx',
        ['wrangler', 'd1', 'execute', 'STUDIO_DB', '--remote', '--yes', '--file', file],
        {
          cwd: appRoot,
          stdio: ['ignore', 'ignore', 'inherit'],
        },
      )
    for (const row of oversized)
      await query(
        STUDIO_DB,
        boundInsertOf(table.name, columns),
        columns.map((column) => sqlValueOf(row[column])),
      )
    copied = await readAll(STUDIO_DB, everyRow, columns)
  }
  // The target may hold rows the studio made itself (a seeded model, a newer log): the moved ones must all be there.
  const keyOf = (row: Row) => JSON.stringify(columns.map((column) => row[column] ?? null))
  const present = new Set(copied.map(keyOf))
  const missing = source.filter((row) => !present.has(keyOf(row))).length
  const same = missing === 0
  if (!same) failures++
  log(
    `${same ? 'ok  ' : 'FAIL'} ${table.name}: ${source.length} moved, ${copied.length} there, ${missing} missing, source ${rowsHash(columns, source).slice(0, 12)}`,
  )
}

if (local) {
  const broken = local.prepare('PRAGMA foreign_key_check').all()
  if (broken.length > 0) failures++
  log(`${broken.length === 0 ? 'ok  ' : 'FAIL'} foreign keys: ${broken.length} broken`)
  local.close()
}
log(`${mode}: ${failures === 0 ? 'every table verified' : `${failures} check(s) failed`} (${run})`)
process.exit(failures === 0 ? 0 : 1)
