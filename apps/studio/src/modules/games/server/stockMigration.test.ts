// Rules: migrations/0053_games_stock.sql (a verdict on what stood before the studio kept the moment counts as it did).
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { expect, it } from 'vitest'
import { migratedDatabase } from '../../../server/test/migratedDatabase'

const migration = readFileSync(
  fileURLToPath(new URL('../../../../migrations/0053_games_stock.sql', import.meta.url).href),
  'utf8',
)
const fill = migration.split('--> statement-breakpoint').find((one) => one.includes('UPDATE'))

it('knows since when every item stands as it is, and nothing of one that cannot be played', () => {
  const { sqlite } = migratedDatabase()
  sqlite.exec('PRAGMA foreign_keys = OFF')
  const keep = sqlite.prepare(
    `INSERT INTO gameItem (gameId, line, item, told, at) VALUES ('harbour', 'views', ?, ?, 0)`,
  )
  const playedAt = (at: string) => ({ stop: 'page', play: { at } })
  const [early, late] = ['2030-01-02T10:00:00Z', '2030-01-02T14:00:00+02:00']
  keep.run('ferry', JSON.stringify({ results: [playedAt(early), playedAt(late)] }))
  keep.run('quay', JSON.stringify({ results: [{ stop: 'photo' }] }))
  keep.run('torn', '{"id":"torn"')

  sqlite.exec(fill ?? '')

  expect(sqlite.prepare('SELECT item, standsSince FROM gameItem ORDER BY item').all()).toEqual([
    { item: 'ferry', standsSince: Date.parse(late) },
    { item: 'quay', standsSince: null },
    { item: 'torn', standsSince: null },
  ])
})
