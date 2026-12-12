/**
 * Brainstorming's ideas (docs/specs/015-studio/brainstorming.md, Ideas and pictures): a direction's
 * three idea cards, each with its picture, written together with their pictures. Every statement
 * filters on the operator's `uid`.
 */

import type { PlayerUid } from '../../../shared/kernel'
import type { BrainstormIdea } from '../../../shared/types/brainstorm'
import type { PictureRepository } from './pictureRepository'
import {
  IDEA_COLUMNS,
  pictureViewOf,
  placeholders,
  type BrainstormDatabase,
  type StoredIdea,
  type StoredPicture,
} from './rows'
import type { SavedRepository } from './savedRepository'

export class IdeaRepository {
  private readonly database: BrainstormDatabase
  private readonly pictures: PictureRepository
  private readonly saved: SavedRepository

  constructor(database: BrainstormDatabase, pictures: PictureRepository, saved: SavedRepository) {
    this.database = database
    this.pictures = pictures
    this.saved = saved
  }

  async ideasOf(uid: PlayerUid, queryIds: ReadonlyArray<string>): Promise<StoredIdea[]> {
    if (queryIds.length === 0) return []
    const { results } = await this.database
      .prepare(
        `SELECT ${IDEA_COLUMNS} FROM brainstormIdeas WHERE uid = ? AND queryId IN (${placeholders(queryIds.length)}) ORDER BY queryId, position`,
      )
      .bind(uid, ...queryIds)
      .all<StoredIdea>()
    return results
  }

  async getIdea(uid: PlayerUid, id: string): Promise<StoredIdea | null> {
    return this.database
      .prepare(`SELECT ${IDEA_COLUMNS} FROM brainstormIdeas WHERE uid = ? AND id = ?`)
      .bind(uid, id)
      .first<StoredIdea>()
  }

  /** Ideas and their pictures, written together. */
  async insertIdeas(
    ideas: ReadonlyArray<StoredIdea>,
    pictures: ReadonlyArray<StoredPicture>,
  ): Promise<void> {
    await this.database.batch([
      ...ideas.map((idea) =>
        this.database
          .prepare(
            `INSERT INTO brainstormIdeas (${IDEA_COLUMNS}) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
          )
          .bind(
            idea.id,
            idea.brainstormId,
            idea.uid,
            idea.queryId,
            idea.position,
            idea.title,
            idea.body,
            idea.pictureId,
            idea.createdAt,
          ),
      ),
      ...pictures.map((picture) => this.pictures.insertPictureStatement(picture)),
    ])
  }

  /** The ideas under these directions, each with its picture and whether it is saved. */
  async viewsOf(
    uid: PlayerUid,
    brainstormId: string,
    directionIds: ReadonlyArray<string>,
  ): Promise<BrainstormIdea[]> {
    const [ideas, pictures, saved] = await Promise.all([
      this.ideasOf(uid, directionIds),
      this.pictures.pictureRowsOf(uid, directionIds),
      this.saved.savedRefsOf(uid, brainstormId),
    ])
    const pictureById = new Map(
      pictures.map((row) => [row.id, pictureViewOf(row, saved.picture.has(row.id))]),
    )
    return ideas.map((idea): BrainstormIdea => ({
      id: idea.id,
      queryId: idea.queryId,
      position: idea.position,
      title: idea.title,
      body: idea.body,
      picture: idea.pictureId === null ? null : (pictureById.get(idea.pictureId) ?? null),
      saved: saved.idea.has(idea.id),
    }))
  }
}
