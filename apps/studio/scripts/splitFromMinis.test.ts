// Rules: scope.md (Migration from minis studio: the generic modules move and keep their data).
import { DatabaseSync } from 'node:sqlite'
import { describe, expect, it } from 'vitest'
import {
  boundInsertOf,
  insertsOf,
  MAX_STATEMENT_BYTES,
  membersOf,
  MOVING_TABLES,
  remapMembers,
  rowsHash,
  sqlLiteral,
  splitBySize,
  unmappedMembers,
} from './splitFromMinis.ts'

const brainstorms = MOVING_TABLES.find((table) => table.name === 'brainstorms')
if (!brainstorms) throw new Error('brainstorms moves')

describe('the data split from minis', () => {
  it('moves the generic tables and leaves the game tools, music, sound effects and the audit log in minis', () => {
    const names = MOVING_TABLES.map((table) => table.name)
    expect(names).toContain('graphicsJobs')
    expect(names).toContain('studioWorkers')
    for (const stays of ['ftdPhotoSets', 'studioSfxJobs', 'studioMusicPrompts', 'studioAuditLog'])
      expect(names).not.toContain(stays)
    expect(MOVING_TABLES.find((table) => table.name === 'workerLogs')?.where).toContain('-7 days')
  })

  it('writes text, numbers, booleans and null as SQL literals, and refuses anything else', () => {
    expect(sqlLiteral("it's")).toBe("'it''s'")
    expect(sqlLiteral(3.5)).toBe('3.5')
    expect(sqlLiteral(true)).toBe('1')
    expect(sqlLiteral(null)).toBe('NULL')
    expect(() => sqlLiteral(Number.NaN)).toThrow('finite')
    expect(() => sqlLiteral({})).toThrow('no SQL literal')
  })

  it('remaps the member columns it knows, and reports the uids no pair maps', () => {
    const members = membersOf(['firebase-webber=member-webber'])
    const rows = [
      { id: 'b1', uid: 'firebase-webber', title: 'firebase-webber' },
      { id: 'b2', uid: 'firebase-other', title: 'x' },
    ]
    expect(remapMembers(rows[0]!, brainstorms, members)).toEqual({
      id: 'b1',
      uid: 'member-webber',
      title: 'firebase-webber',
    })
    expect(unmappedMembers(brainstorms, rows, members)).toEqual(new Map([['firebase-other', 1]]))
    expect(() => membersOf(['no-pair'])).toThrow('old=new')
  })

  it('loads its inserts into a database as the same rows, and the minis row wins over a seeded one', () => {
    const database = new DatabaseSync(':memory:')
    database.exec(
      'CREATE TABLE studioModels (id TEXT PRIMARY KEY, displayName TEXT, enabled INTEGER)',
    )
    database.exec("INSERT INTO studioModels VALUES ('lama', 'Seeded', 0)")
    const columns = ['id', 'displayName', 'enabled']
    const rows = [
      { id: 'lama', displayName: "LaMa's remover", enabled: 1 },
      { id: 'vision', displayName: 'Vision', enabled: null },
    ]
    database.exec(insertsOf('studioModels', columns, rows))
    const loaded = database
      .prepare('SELECT id, displayName, enabled FROM studioModels ORDER BY id')
      .all()
    expect(rowsHash(columns, loaded)).toBe(rowsHash(columns, rows))
  })
})

describe('splitBySize', () => {
  it('sends a row too long for one statement with bound values, and keeps the rest in the file', () => {
    const columns = ['id', 'task']
    const rows = [
      { id: 'small', task: 'x' },
      { id: 'big', task: 'y'.repeat(MAX_STATEMENT_BYTES) },
    ]
    const { inFile, oversized } = splitBySize('graphicsJobs', columns, rows)
    expect(inFile.map((row) => row.id)).toEqual(['small'])
    expect(oversized.map((row) => row.id)).toEqual(['big'])
    expect(boundInsertOf('graphicsJobs', columns)).toBe(
      'INSERT OR REPLACE INTO graphicsJobs (id, task) VALUES (?, ?)',
    )
  })
})
