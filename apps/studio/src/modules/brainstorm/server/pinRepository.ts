/**
 * Brainstorming's pins (docs/specs/015-studio/brainstorming.md, Pins and saved resources): a kept
 * view of a base query, at most one per query. Every statement filters on the operator's `uid`.
 */

import type { PlayerUid } from '../../../shared/kernel'
import type { BrainstormPin, BrainstormView } from '../../../shared/types/brainstorm'
import { placeholders, type BrainstormDatabase } from './rows'

export class PinRepository {
  private readonly database: BrainstormDatabase

  constructor(database: BrainstormDatabase) {
    this.database = database
  }

  async pinsOf(uid: PlayerUid, brainstormId: string): Promise<BrainstormPin[]> {
    const { results } = await this.database
      .prepare(
        'SELECT n.id, n.queryId, n.view, q.text FROM brainstormPins n JOIN brainstormQueries q ON q.id = n.queryId AND q.uid = n.uid WHERE n.uid = ? AND n.brainstormId = ? ORDER BY n.createdAt DESC, n.id DESC',
      )
      .bind(uid, brainstormId)
      .all<{ id: string; queryId: string; view: BrainstormView; text: string }>()
    if (results.length === 0) return []
    const { results: titles } = await this.database
      .prepare(
        `SELECT parentId, title FROM brainstormQueries WHERE uid = ? AND kind != 'typed' AND parentId IN (${placeholders(results.length)}) ORDER BY setIndex, position`,
      )
      .bind(uid, ...results.map((pin) => pin.queryId))
      .all<{ parentId: string; title: string }>()
    return results.map((pin) => ({
      ...pin,
      directionTitles: titles.filter((row) => row.parentId === pin.queryId).map((row) => row.title),
    }))
  }

  async pin(input: {
    readonly id: string
    readonly brainstormId: string
    readonly uid: PlayerUid
    readonly queryId: string
    readonly view: BrainstormView
    readonly createdAt: string
  }): Promise<string> {
    await this.database
      .prepare(
        'INSERT INTO brainstormPins (id, brainstormId, uid, queryId, view, createdAt) VALUES (?, ?, ?, ?, ?, ?) ON CONFLICT (brainstormId, queryId) DO UPDATE SET view = excluded.view, createdAt = excluded.createdAt',
      )
      .bind(input.id, input.brainstormId, input.uid, input.queryId, input.view, input.createdAt)
      .run()
    const row = await this.database
      .prepare('SELECT id FROM brainstormPins WHERE uid = ? AND brainstormId = ? AND queryId = ?')
      .bind(input.uid, input.brainstormId, input.queryId)
      .first<{ id: string }>()
    return row?.id ?? input.id
  }

  async deletePin(uid: PlayerUid, id: string): Promise<boolean> {
    const result = await this.database
      .prepare('DELETE FROM brainstormPins WHERE uid = ? AND id = ?')
      .bind(uid, id)
      .run()
    return result.meta.changes === 1
  }
}
