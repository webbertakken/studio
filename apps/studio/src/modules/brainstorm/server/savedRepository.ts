/**
 * Brainstorming's saved resources (docs/specs/015-studio/brainstorming.md, Pins and saved
 * resources): the pictures and ideas an operator kept. Every statement filters on the operator's `uid`.
 */

import type { PlayerUid } from '../../../shared/kernel'
import type { SavedKind, SavedResource } from '../../../shared/types/brainstorm'
import {
  IDEA_COLUMNS,
  PICTURE_COLUMNS,
  PICTURE_JOIN,
  pictureViewOf,
  placeholders,
  type BrainstormDatabase,
  type PictureRow,
  type StoredIdea,
} from './rows'

export class SavedRepository {
  private readonly database: BrainstormDatabase

  constructor(database: BrainstormDatabase) {
    this.database = database
  }

  async savedRefsOf(
    uid: PlayerUid,
    brainstormId: string,
  ): Promise<Record<SavedKind, ReadonlySet<string>>> {
    const { results } = await this.database
      .prepare('SELECT kind, refId FROM brainstormSaved WHERE uid = ? AND brainstormId = ?')
      .bind(uid, brainstormId)
      .all<{ kind: SavedKind; refId: string }>()
    return {
      picture: new Set(results.filter((row) => row.kind === 'picture').map((row) => row.refId)),
      idea: new Set(results.filter((row) => row.kind === 'idea').map((row) => row.refId)),
    }
  }

  /** A brainstorm's saved resources, newest first. */
  async savedOf(uid: PlayerUid, brainstormId: string): Promise<SavedResource[]> {
    const { results } = await this.database
      .prepare(
        'SELECT id, kind, refId FROM brainstormSaved WHERE uid = ? AND brainstormId = ? ORDER BY createdAt DESC, id DESC',
      )
      .bind(uid, brainstormId)
      .all<{ id: string; kind: SavedKind; refId: string }>()
    if (results.length === 0) return []
    const ideaIds = results.filter((row) => row.kind === 'idea').map((row) => row.refId)
    const { results: ideas } =
      ideaIds.length === 0
        ? { results: [] as StoredIdea[] }
        : await this.database
            .prepare(
              `SELECT ${IDEA_COLUMNS} FROM brainstormIdeas WHERE uid = ? AND id IN (${placeholders(ideaIds.length)})`,
            )
            .bind(uid, ...ideaIds)
            .all<StoredIdea>()
    const pictureIds = [
      ...results.filter((row) => row.kind === 'picture').map((row) => row.refId),
      ...ideas.flatMap((idea) => (idea.pictureId === null ? [] : [idea.pictureId])),
    ]
    const { results: pictures } =
      pictureIds.length === 0
        ? { results: [] as PictureRow[] }
        : await this.database
            .prepare(
              `SELECT ${PICTURE_COLUMNS} ${PICTURE_JOIN} WHERE p.uid = ? AND p.id IN (${placeholders(pictureIds.length)})`,
            )
            .bind(uid, ...pictureIds)
            .all<PictureRow>()
    const savedPictures = new Set(
      results.filter((row) => row.kind === 'picture').map((row) => row.refId),
    )
    const pictureById = new Map(
      pictures.map((row) => [row.id, pictureViewOf(row, savedPictures.has(row.id))]),
    )
    return results.flatMap((row): SavedResource[] => {
      if (row.kind === 'picture') {
        const picture = pictureById.get(row.refId)
        return picture === undefined ? [] : [{ id: row.id, kind: 'picture', picture }]
      }
      const idea = ideas.find((each) => each.id === row.refId)
      if (idea === undefined) return []
      return [
        {
          id: row.id,
          kind: 'idea',
          queryId: idea.queryId,
          idea: {
            id: idea.id,
            queryId: idea.queryId,
            position: idea.position,
            title: idea.title,
            body: idea.body,
            picture: idea.pictureId === null ? null : (pictureById.get(idea.pictureId) ?? null),
            saved: true,
          },
        },
      ]
    })
  }

  /** Save a picture or an idea; saving it again answers the same saved resource. */
  async save(input: {
    readonly id: string
    readonly brainstormId: string
    readonly uid: PlayerUid
    readonly kind: SavedKind
    readonly refId: string
    readonly createdAt: string
  }): Promise<SavedResource | null> {
    await this.database
      .prepare(
        'INSERT INTO brainstormSaved (id, brainstormId, uid, kind, refId, createdAt) VALUES (?, ?, ?, ?, ?, ?) ON CONFLICT (brainstormId, kind, refId) DO NOTHING',
      )
      .bind(input.id, input.brainstormId, input.uid, input.kind, input.refId, input.createdAt)
      .run()
    const saved = await this.savedOf(input.uid, input.brainstormId)
    return (
      saved.find((each) =>
        each.kind === 'picture' ? each.picture.id === input.refId : each.idea.id === input.refId,
      ) ?? null
    )
  }

  /** Remove a saved resource; false when it was not the caller's. */
  async unsave(uid: PlayerUid, id: string): Promise<boolean> {
    const result = await this.database
      .prepare('DELETE FROM brainstormSaved WHERE uid = ? AND id = ?')
      .bind(uid, id)
      .run()
    return result.meta.changes === 1
  }
}
