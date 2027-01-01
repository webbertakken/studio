// Rules: migrations/0052_games_files.sql (what a game sent before the studio kept a list of it need not be sent again).
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { expect, it } from 'vitest'
import { migratedDatabase } from '../../../server/test/migratedDatabase'

const migration = readFileSync(
  fileURLToPath(new URL('../../../../migrations/0052_games_files.sql', import.meta.url).href),
  'utf8',
)
const [, fill] = migration.split('--> statement-breakpoint')

const named = (digit: string) => `${digit.repeat(64)}.webp`

it('lists every picture that an item names, and no other words', () => {
  const { sqlite } = migratedDatabase()
  const item = {
    id: 'ferry',
    name: named('9'),
    results: [
      { stop: 'looks', pictures: [{ file: named('1'), alt: 'The ferry' }, { file: named('2') }] },
      { stop: 'changes', places: [{ id: 'lamp', takes: [{ id: 'dark', file: named('3') }] }] },
      { stop: 'page', play: { files: [named('4'), named('1')], rings: [[10, 20, 5]] } },
    ],
  }
  sqlite.exec('PRAGMA foreign_keys = OFF')
  const keep = sqlite.prepare(
    `INSERT INTO gameItem (gameId, line, item, told, at) VALUES (?, 'views', ?, ?, 0)`,
  )
  keep.run('harbour', 'ferry', JSON.stringify(item))
  keep.run('harbour', 'ferry-again', JSON.stringify(item))
  keep.run('tram', 'torn', '{"id":"torn"')
  keep.run('tram', 'stop', JSON.stringify({ results: [{ pictures: [{ file: named('1') }] }] }))

  sqlite.exec(fill ?? '')

  expect(sqlite.prepare('SELECT gameId, name FROM gameFile ORDER BY gameId, name').all()).toEqual([
    { gameId: 'harbour', name: named('1') },
    { gameId: 'harbour', name: named('2') },
    { gameId: 'harbour', name: named('3') },
    { gameId: 'harbour', name: named('4') },
    { gameId: 'tram', name: named('1') },
  ])
})
