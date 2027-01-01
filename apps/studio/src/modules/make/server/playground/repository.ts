/**
 * The Playground's pictures in D1 (`studioPlaygroundImages`, migration 0052). A stored row keeps its
 * picture's asset key and its run; the page reads `PlaygroundImage`, with the picture's served path.
 */

import type { D1Like } from '../../../../server/db/d1Like'
import { jsonOrNull } from '../../../../shared/jsonText'
import type { PlayerUid } from '../../../../shared/kernel'
import { EditShape } from '../../../../shared/types/editShape'
import type { ModelRole } from '../../../../shared/types/modelRoles'
import type { PlaygroundImage, PlaygroundOrigin } from '../../../../shared/types/playground'

export type StoredPlaygroundImage = {
  readonly id: string
  readonly uid: PlayerUid
  readonly parentId: string | null
  readonly origin: PlaygroundOrigin
  readonly prompt: string | null
  readonly role: ModelRole | null
  readonly modelId: string | null
  readonly route: 'local' | 'hosted' | null
  readonly runId: string | null
  readonly status: PlaygroundImage['status']
  readonly error: string | null
  /** `{game}/{type}/{name}` of the picture; its stored file is `<assetKey>/latest.<ext>`. */
  readonly assetKey: string | null
  readonly width: number | null
  readonly height: number | null
  readonly estimateMicroUsd: number
  /** An edit's shape, as JSON (`EditShape`); null for anything else. */
  readonly shape: string | null
  readonly createdAt: string
}

const COLUMNS =
  'id, uid, parentId, origin, prompt, role, modelId, route, runId, status, error, assetKey, width, height, estimateMicroUsd, shape, createdAt'

/**
 * A picture as the page sees it: served through the Playground's own authenticated route, with when a machine took
 * the run it is in.
 */
export const viewOf = (
  image: StoredPlaygroundImage,
  startedAt: string | null = null,
): PlaygroundImage => ({
  id: image.id,
  parentId: image.parentId,
  origin: image.origin,
  prompt: image.prompt,
  role: image.role,
  modelId: image.modelId,
  route: image.route,
  status: image.status,
  error: image.error,
  asset: image.assetKey,
  picturePath: image.assetKey ? `/api/v1/playground/images/${image.id}/picture` : null,
  width: image.width,
  height: image.height,
  estimateMicroUsd: image.estimateMicroUsd,
  shape: jsonOrNull(image.shape, EditShape.decode),
  startedAt,
  createdAt: image.createdAt,
})

export class PlaygroundRepository {
  private readonly database: D1Like

  constructor(database: D1Like) {
    this.database = database
  }

  /** An account's thread, oldest first. */
  async list(uid: PlayerUid): Promise<StoredPlaygroundImage[]> {
    const { results } = await this.database
      .prepare(
        `SELECT ${COLUMNS} FROM studioPlaygroundImages WHERE uid = ? ORDER BY createdAt ASC, id ASC`,
      )
      .bind(uid)
      .all<StoredPlaygroundImage>()
    return results
  }

  /**
   * The part of an account's thread a page shows, oldest first: its `newest` pictures, every picture that is not done
   * and the one `holding` names, each with its whole work (the picture it began with and every change made of it).
   */
  async newestWorks(
    uid: PlayerUid,
    { newest, holding }: { readonly newest: number; readonly holding: string | null },
  ): Promise<StoredPlaygroundImage[]> {
    const { results } = await this.database
      .prepare(
        `WITH RECURSIVE
          asked (id, parentId) AS (
            SELECT * FROM (
              SELECT id, parentId FROM studioPlaygroundImages WHERE uid = ?1 ORDER BY createdAt DESC, id DESC LIMIT ?2
            )
            UNION SELECT id, parentId FROM studioPlaygroundImages WHERE uid = ?1 AND status <> 'done'
            UNION SELECT id, parentId FROM studioPlaygroundImages WHERE id = ?3 AND uid = ?1
          ),
          origins (id, parentId) AS (
            SELECT id, parentId FROM asked
            UNION SELECT parent.id, parent.parentId
              FROM origins CROSS JOIN studioPlaygroundImages parent ON parent.id = origins.parentId
              WHERE parent.uid = ?1
          ),
          works (id) AS (
            SELECT id FROM origins
            UNION SELECT change.id
              FROM works CROSS JOIN studioPlaygroundImages change ON change.parentId = works.id
              WHERE change.uid = ?1
          )
        SELECT ${COLUMNS} FROM studioPlaygroundImages WHERE id IN (SELECT id FROM works)
        ORDER BY createdAt ASC, id ASC`,
      )
      .bind(uid, newest, holding)
      .all<StoredPlaygroundImage>()
    return results
  }

  async get(uid: PlayerUid, id: string): Promise<StoredPlaygroundImage | null> {
    return this.database
      .prepare(`SELECT ${COLUMNS} FROM studioPlaygroundImages WHERE uid = ? AND id = ?`)
      .bind(uid, id)
      .first<StoredPlaygroundImage>()
  }

  async add(image: StoredPlaygroundImage): Promise<void> {
    await this.database
      .prepare(
        `INSERT INTO studioPlaygroundImages (${COLUMNS}) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .bind(
        image.id,
        image.uid,
        image.parentId,
        image.origin,
        image.prompt,
        image.role,
        image.modelId,
        image.route,
        image.runId,
        image.status,
        image.error,
        image.assetKey,
        image.width,
        image.height,
        image.estimateMicroUsd,
        image.shape,
        image.createdAt,
      )
      .run()
  }

  /**
   * Move a picture from `from` to its run's state: settled once its run landed or failed (an edit lands, to be
   * composited), pending again while a failed local run's job runs anew; false when it was no longer `from`.
   */
  async settle(
    id: string,
    from: 'pending' | 'failed',
    outcome: {
      readonly status: 'pending' | 'landed' | 'done' | 'failed'
      readonly error: string | null
      readonly assetKey: string | null
      /** The landed picture's own size, when it was read; the recorded size stays otherwise. */
      readonly size?: { readonly width: number; readonly height: number } | null
    },
  ): Promise<boolean> {
    const result = await this.database
      .prepare(
        `UPDATE studioPlaygroundImages SET status = ?, error = ?, assetKey = ?, width = COALESCE(?, width), height = COALESCE(?, height) WHERE id = ? AND status = ?`,
      )
      .bind(
        outcome.status,
        outcome.error,
        outcome.assetKey,
        outcome.size?.width ?? null,
        outcome.size?.height ?? null,
        id,
        from,
      )
      .run()
    return result.meta.changes === 1
  }

  /**
   * Point a picture whose hosted run failed at the run that was asked in its place, pending again; false when it was
   * no longer that failure.
   */
  async askedAgain(
    id: string,
    failedRunId: string,
    run: { readonly runId: string; readonly estimateMicroUsd: number },
  ): Promise<boolean> {
    const result = await this.database
      .prepare(
        `UPDATE studioPlaygroundImages SET status = 'pending', error = NULL, runId = ?, estimateMicroUsd = ? WHERE id = ? AND status = 'failed' AND runId = ?`,
      )
      .bind(run.runId, run.estimateMicroUsd, id, failedRunId)
      .run()
    return result.meta.changes === 1
  }

  /** An edit's composite is stored: the picture is done; false when it had not landed. */
  async composited(id: string, assetKey: string): Promise<boolean> {
    const result = await this.database
      .prepare(
        `UPDATE studioPlaygroundImages SET status = 'done', assetKey = ? WHERE id = ? AND status = 'landed'`,
      )
      .bind(assetKey, id)
      .run()
    return result.meta.changes === 1
  }
}
