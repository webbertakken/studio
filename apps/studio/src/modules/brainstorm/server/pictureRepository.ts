/**
 * Brainstorming's pictures in D1 (docs/specs/015-studio/brainstorming.md, Pictures): their rows,
 * read with their job's state, set aside when the operator moves on, and the picture models.
 * Every statement filters on the operator's `uid`.
 */

import {
  BRAINSTORM_GAME_ID,
  PICTURE_MODELS,
  WARM_UP_GAME_ID,
} from '../../../shared/brainstorm/limits'
import type { PlayerUid } from '../../../shared/kernel'
import type { PictureModelOption, PictureSlot } from '../../../shared/types/brainstorm'
import {
  DIRECTION_IDS,
  OWNED_BY,
  PICTURE_COLUMNS,
  PICTURE_JOIN,
  placeholders,
  SUPERSEDED,
  type BrainstormDatabase,
  type PictureRow,
  type StoredPicture,
} from './rows'

export class PictureRepository {
  private readonly database: BrainstormDatabase

  constructor(database: BrainstormDatabase) {
    this.database = database
  }

  async pictureRowsOf(uid: PlayerUid, queryIds: ReadonlyArray<string>): Promise<PictureRow[]> {
    if (queryIds.length === 0) return []
    const { results } = await this.database
      .prepare(
        `SELECT ${PICTURE_COLUMNS} ${PICTURE_JOIN} WHERE ${OWNED_BY} AND p.queryId IN (${placeholders(queryIds.length)}) ORDER BY p.queryId, p.slot, p.position, p.createdAt`,
      )
      .bind(uid, ...queryIds)
      .all<PictureRow>()
    return results
  }

  /** A query's Gallery takes, by position (spec, Gallery view). */
  async takeRowsOf(uid: PlayerUid, queryId: string): Promise<PictureRow[]> {
    const { results } = await this.database
      .prepare(
        `SELECT ${PICTURE_COLUMNS} ${PICTURE_JOIN} WHERE ${OWNED_BY} AND p.queryId = ? AND p.slot = 'gallery' ORDER BY p.position`,
      )
      .bind(uid, queryId)
      .all<PictureRow>()
    return results
  }

  async getPicture(uid: PlayerUid, id: string): Promise<PictureRow | null> {
    return this.database
      .prepare(`SELECT ${PICTURE_COLUMNS} ${PICTURE_JOIN} WHERE p.uid = ? AND p.id = ?`)
      .bind(uid, id)
      .first<PictureRow>()
  }

  async insertPictures(pictures: ReadonlyArray<StoredPicture>): Promise<void> {
    if (pictures.length === 0) return
    await this.database.batch(pictures.map((picture) => this.insertPictureStatement(picture)))
  }

  /** A lens's pictures that are not saved (Shuffle removes them; spec, Ideas and pictures). */
  async unsavedPictureIds(uid: PlayerUid, queryId: string, slot: PictureSlot): Promise<string[]> {
    const { results } = await this.database
      .prepare(
        `SELECT p.id FROM brainstormPictures p WHERE ${OWNED_BY} AND p.queryId = ? AND p.slot = ? AND NOT EXISTS (SELECT 1 FROM brainstormSaved s WHERE s.uid = p.uid AND s.kind = 'picture' AND s.refId = p.id)`,
      )
      .bind(uid, queryId, slot)
      .all<{ id: string }>()
    return results.map((row) => row.id)
  }

  /**
   * Delete a lens's unsaved pictures, their queued jobs set aside; its saved ones stay in Saved
   * resources and leave its grid once the new six are written (`currentLens`). Answers the
   * deleted ids.
   */
  async clearLens(uid: PlayerUid, queryId: string, slot: PictureSlot): Promise<string[]> {
    const unsaved = await this.unsavedPictureIds(uid, queryId, slot)
    await this.database.batch([
      ...this.supersedeStatements(uid, unsaved),
      ...(unsaved.length === 0
        ? []
        : [
            this.database
              .prepare(
                `DELETE FROM brainstormPictures WHERE uid = ? AND id IN (${placeholders(unsaved.length)})`,
              )
              .bind(uid, ...unsaved),
          ]),
    ])
    return unsaved
  }

  /** The pictures the operator has queued or running, across every brainstorm. */
  async countInFlightPictures(uid: PlayerUid): Promise<number> {
    const row = await this.database
      .prepare(
        `SELECT COUNT(*) AS n FROM graphicsJobs j JOIN brainstormPictures p ON p.id = j.id WHERE j.gameId = '${BRAINSTORM_GAME_ID}' AND j.status IN ('queued', 'claimed') AND ${OWNED_BY}`,
      )
      .bind(uid)
      .first<{ n: number }>()
    return row?.n ?? 0
  }

  /** A picture queued again keeps its row; it gets a fresh seed and the model it now runs on. */
  async requeuePicture(uid: PlayerUid, id: string, seed: number, modelId: string): Promise<void> {
    await this.database
      .prepare('UPDATE brainstormPictures SET seed = ?, modelId = ? WHERE uid = ? AND id = ?')
      .bind(seed, modelId, uid, id)
      .run()
  }

  /**
   * Set aside the operator's queued pictures of every query but `queryId` and its directions
   * (spec, Expanding a query). The directions are read by the statement itself, so a direction
   * written while the operator moves is kept too.
   */
  supersedeAwayFromStatement(uid: PlayerUid, queryId: string) {
    return this.database
      .prepare(
        `UPDATE graphicsJobs SET status = 'failed', lastError = '${SUPERSEDED}', updatedAt = strftime('%Y-%m-%dT%H:%M:%fZ', 'now') WHERE gameId = '${BRAINSTORM_GAME_ID}' AND status = 'queued' AND EXISTS (SELECT 1 FROM brainstormPictures p WHERE p.id = graphicsJobs.id AND ${OWNED_BY} AND p.queryId NOT IN (SELECT ? UNION ALL ${DIRECTION_IDS}))`,
      )
      .bind(uid, queryId, uid, queryId)
  }

  /** The enabled picture models Brainstorming offers, in the picker's order. */
  async pictureModels(): Promise<PictureModelOption[]> {
    const { results } = await this.database
      .prepare(
        `SELECT id, displayName FROM studioModels WHERE enabled = 1 AND id IN (${placeholders(PICTURE_MODELS.length)})`,
      )
      .bind(...PICTURE_MODELS)
      .all<PictureModelOption>()
    return PICTURE_MODELS.flatMap((id) => results.filter((model) => model.id === id))
  }

  /** Whether a `brainstorm` or warm-up job changed in the last `seconds`: the workers are warm. */
  async jobChangedWithin(seconds: number): Promise<boolean> {
    // The `+` keeps SQLite from finding them by project, which reads every picture ever made.
    const row = await this.database
      .prepare(
        `SELECT 1 AS found FROM graphicsJobs WHERE +gameId IN (?, ?)
         AND updatedAt > strftime('%Y-%m-%dT%H:%M:%fZ', 'now', ?) LIMIT 1`,
      )
      .bind(BRAINSTORM_GAME_ID, WARM_UP_GAME_ID, `-${seconds} seconds`)
      .first<{ found: number }>()
    return row !== null
  }

  async pictureIdsOfBrainstorm(uid: PlayerUid, brainstormId: string): Promise<string[]> {
    const { results } = await this.database
      .prepare('SELECT id FROM brainstormPictures WHERE uid = ? AND brainstormId = ?')
      .bind(uid, brainstormId)
      .all<{ id: string }>()
    return results.map((row) => row.id)
  }

  /** Set the queued jobs of these pictures aside; the ids are the operator's own pictures. */
  supersedeStatements(uid: PlayerUid, pictureIds: ReadonlyArray<string>) {
    if (pictureIds.length === 0) return []
    return [
      this.database
        .prepare(
          `UPDATE graphicsJobs SET status = 'failed', lastError = '${SUPERSEDED}', updatedAt = strftime('%Y-%m-%dT%H:%M:%fZ', 'now') WHERE gameId = '${BRAINSTORM_GAME_ID}' AND status = 'queued' AND id IN (${placeholders(pictureIds.length)}) AND EXISTS (SELECT 1 FROM brainstormPictures p WHERE p.id = graphicsJobs.id AND ${OWNED_BY})`,
        )
        .bind(...pictureIds, uid),
    ]
  }

  insertPictureStatement(picture: StoredPicture) {
    return this.database
      .prepare(
        'INSERT INTO brainstormPictures (id, brainstormId, uid, queryId, slot, position, direction, prompt, fullPrompt, modelId, seed, createdAt) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)',
      )
      .bind(
        picture.id,
        picture.brainstormId,
        picture.uid,
        picture.queryId,
        picture.slot,
        picture.position,
        picture.direction,
        picture.prompt,
        picture.fullPrompt,
        picture.modelId,
        picture.seed,
        picture.createdAt,
      )
  }
}
