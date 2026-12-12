/**
 * Shared in-memory D1 test harness for the registry route suites
 * (models / profiles / game-settings).  Wraps `node:sqlite` as the
 * smallest `D1Database` surface drizzle actually uses and inlines the
 * DDL from `0016_model_registry.sql` so the tests exercise real SQL +
 * the JSON columns without loading the wrangler migration runner.
 * Like D1, a statement binding more than 100 parameters fails.
 */
import { D1_MAX_BOUND_PARAMETERS } from '../../../../../shared/kernel'
import { drizzle } from 'drizzle-orm/d1'
import { readdirSync, readFileSync } from 'node:fs'
import { DatabaseSync } from 'node:sqlite'
import { fileURLToPath } from 'node:url'

export type RegistryTestDatabase = ReturnType<typeof drizzle>

/** Wrap node:sqlite as the smallest D1Database surface drizzle uses. */
function makeD1Stub(sqlite: DatabaseSync): D1Database {
  function runStatement(
    prepared: ReturnType<DatabaseSync['prepare']>,
    method: 'run' | 'all' | 'first' | 'raw',
    params: unknown[],
  ) {
    // D1 refuses a statement past its bound-parameter cap; the local SQLite does not, so enforce it.
    if (params.length > D1_MAX_BOUND_PARAMETERS) {
      throw new Error(`D1_ERROR: too many SQL variables: ${String(params.length)}`)
    }
    if (method === 'run') {
      const info = prepared.run(...(params as never[]))
      return {
        success: true,
        meta: { changes: Number(info.changes), last_row_id: Number(info.lastInsertRowid) },
      }
    }
    if (method === 'first') {
      return prepared.get(...(params as never[])) ?? null
    }
    if (method === 'all') {
      const rows = prepared.all(...(params as never[])) as Record<string, unknown>[]
      return { results: rows, success: true, meta: { changes: rows.length, last_row_id: 0 } }
    }
    // Like D1's raw(): every column in order, even two of one name (a join's ids).
    prepared.setReturnArrays(true)
    return prepared.all(...(params as never[]))
  }

  function statement(sql: string): D1PreparedStatement {
    const params: unknown[] = []
    const self: D1PreparedStatement = {
      bind(...args: unknown[]) {
        params.push(...args)
        return self
      },
      first: async (_col?: string) => runStatement(sqlite.prepare(sql), 'first', params),
      run: async () => runStatement(sqlite.prepare(sql), 'run', params) as never,
      all: async () =>
        runStatement(sqlite.prepare(sql), 'all', params) as {
          results: unknown[]
          success: boolean
          meta: unknown
        },
      raw: async () => runStatement(sqlite.prepare(sql), 'raw', params),
    } as unknown as D1PreparedStatement
    return self
  }

  return {
    prepare: (sql: string) => statement(sql),
    // Like D1, a batch answers every statement with its rows (empty for writes), in order.
    batch: async (statements: D1PreparedStatement[]) => {
      const results: unknown[] = []
      for (const s of statements) results.push(await s.all())
      return results as D1Result[]
    },
    dump: async () => new ArrayBuffer(0),
    exec: async (sql: string) => {
      sqlite.exec(sql)
      return { count: 0, duration: 0 }
    },
  } as unknown as D1Database
}

/** The registry DDL (studioModels / studioTaskProfiles / studioGameSettings). */
const REGISTRY_DDL = `
  CREATE TABLE studioModels (
    id                  TEXT PRIMARY KEY,
    displayName         TEXT NOT NULL,
    kind                TEXT NOT NULL,
    engine              TEXT NOT NULL,
    vramGbEstimate      REAL NOT NULL DEFAULT 0,
    description         TEXT,
    filesJson           TEXT NOT NULL DEFAULT '[]',
    cliDefaultsJson     TEXT NOT NULL DEFAULT '{}',
    supportedFieldsJson TEXT NOT NULL DEFAULT '[]',
    exposedFieldsJson   TEXT NOT NULL DEFAULT '[]',
    defaultSettingsJson TEXT NOT NULL DEFAULT '{}',
    staticCheckJson     TEXT,
    liveCheckJson       TEXT,
    enabled             INTEGER NOT NULL DEFAULT 1,
    addedBy             TEXT,
    createdAt           TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
    updatedAt           TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
  );
  CREATE TABLE studioTaskProfiles (
    id                 TEXT PRIMARY KEY,
    displayName        TEXT NOT NULL,
    kind               TEXT NOT NULL,
    requiredFieldsJson TEXT NOT NULL DEFAULT '[]',
    inputsJson         TEXT NOT NULL DEFAULT '{}',
    outputsJson        TEXT NOT NULL DEFAULT '{}',
    settingsJson       TEXT NOT NULL DEFAULT '{}',
    defaultModelId     TEXT,
    enabled            INTEGER NOT NULL DEFAULT 1,
    createdAt          TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
    updatedAt          TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
  );
  CREATE TABLE studioGameSettings (
    gameId        TEXT NOT NULL,
    profileKey    TEXT NOT NULL,
    profileId     TEXT NOT NULL,
    modelId       TEXT,
    overridesJson TEXT NOT NULL DEFAULT '{}',
    createdAt     TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
    updatedAt     TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
    PRIMARY KEY (gameId, profileKey)
  );
`

/** Fresh in-memory registry database with all three tables. */
export function makeRegistryDatabase(): RegistryTestDatabase {
  const sqlite = new DatabaseSync(':memory:')
  sqlite.exec(REGISTRY_DDL)
  return drizzle(makeD1Stub(sqlite))
}

let migratedImage: Uint8Array | undefined

/**
 * Every `migrations/graphics` migration applied, in order, as a serialised database: replayed once per
 * test process (about 15 ms idle, 25 ms under load), where a copy of it takes a fifth of a millisecond.
 */
function migratedDatabaseImage(): Uint8Array {
  if (migratedImage !== undefined) return migratedImage
  const sqlite = new DatabaseSync(':memory:')
  const migrationsDirectory = fileURLToPath(
    new URL('../../../../../../migrations/graphics', import.meta.url),
  )
  const migrations = readdirSync(migrationsDirectory)
    .filter((file) => file.endsWith('.sql'))
    .toSorted()
  for (const file of migrations) {
    sqlite.exec(readFileSync(`${migrationsDirectory}/${file}`, 'utf8'))
  }
  migratedImage = sqlite.serialize()
  sqlite.close()
  return migratedImage
}

/** A fresh in-memory `D1Database` with every `migrations/graphics` migration applied: its own copy. */
export function makeStudioTestD1(): D1Database {
  const sqlite = new DatabaseSync(':memory:')
  sqlite.deserialize(migratedDatabaseImage())
  return makeD1Stub(sqlite)
}

/** Fresh in-memory database with every `migrations/graphics` migration applied, in order. */
export function makeStudioTestDatabase(): RegistryTestDatabase {
  return drizzle(makeStudioTestD1())
}
