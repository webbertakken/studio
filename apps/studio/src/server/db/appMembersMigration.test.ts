// Rules: migrations/0017_app_members.sql (each studio owner keeps the apps approved so far, installed; nobody else is
// allowed an app until the owner offers it).
import { readdirSync, readFileSync } from 'node:fs'
import { DatabaseSync } from 'node:sqlite'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'

const MIGRATIONS = fileURLToPath(new URL('../../../migrations/', import.meta.url).href)
const THIS = '0017_app_members.sql'

const applied = (sqlite: DatabaseSync, keep: (file: string) => boolean) => {
  for (const file of readdirSync(MIGRATIONS)
    .filter((name) => name.endsWith('.sql') && keep(name))
    .toSorted()) {
    sqlite.exec(readFileSync(MIGRATIONS + file, 'utf8'))
  }
}

const migrated = () => {
  const sqlite = new DatabaseSync(':memory:')
  sqlite.exec('PRAGMA foreign_keys = ON')
  applied(sqlite, (file) => file < THIS)
  const person = sqlite.prepare(
    'INSERT INTO user (id, name, email, role, createdAt, updatedAt) VALUES (?, ?, ?, ?, 0, 0)',
  )
  person.run('webber', 'Webber', 'webber@studio.test', 'owner')
  person.run('fish', 'Fish', 'fish@studio.test', 'member')
  const app = sqlite.prepare(
    "INSERT INTO connectedApp (id, origin, manifest, status, approvedScopes, addedBy, addedAt, readAt) VALUES (?, ?, '{}', ?, '[]', 'webber', 0, 0)",
  )
  app.run('minis', 'https://minis.test', 'approved')
  app.run('draft', 'https://draft.test', 'pending')
  applied(sqlite, (file) => file >= THIS)
  return sqlite
}

describe('the app members migration', () => {
  it('installs each approved app for the owner, and offers nobody else anything', () => {
    const rows = migrated()
      .prepare('SELECT appId, memberId, allowedBy, installedAt FROM appMember')
      .all() as { appId: string; memberId: string; allowedBy: string; installedAt: number }[]
    expect(rows.map(({ appId, memberId, allowedBy }) => ({ appId, memberId, allowedBy }))).toEqual([
      { appId: 'minis', memberId: 'webber', allowedBy: 'webber' },
    ])
    expect(rows[0]?.installedAt).toBeGreaterThan(0)
  })

  it("removes a person's places with the person", () => {
    const sqlite = migrated()
    sqlite
      .prepare(
        "INSERT INTO appMember (appId, memberId, allowedBy, allowedAt) VALUES ('minis', 'fish', 'webber', 0)",
      )
      .run()
    sqlite.prepare("DELETE FROM user WHERE id = 'fish'").run()
    expect(sqlite.prepare('SELECT memberId FROM appMember').all()).toEqual([{ memberId: 'webber' }])
  })
})
