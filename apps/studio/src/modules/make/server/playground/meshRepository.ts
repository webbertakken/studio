/**
 * The Playground's 3D runs in D1 (`studioPlaygroundMeshes`, migration 0075): a stored row keeps its
 * picture's run-input key and, once done, its GLB's asset key; the page reads `PlaygroundMesh`, with
 * both served through the Playground's own authenticated routes.
 */

import type { D1Like } from '../../../../server/db/d1Like'
import type { PlayerUid } from '../../../../shared/kernel'
import type { PlaygroundMesh } from '../../../../shared/types/playground'

export type StoredPlaygroundMesh = {
  readonly id: string
  readonly uid: PlayerUid
  readonly modelId: string
  readonly status: PlaygroundMesh['status']
  readonly error: string | null
  /** The R2 key of its picture: the run input its worker read. */
  readonly pictureKey: string
  /** `{game}/{type}/{name}` of its GLB; the stored file is `<assetKey>/latest.glb`. */
  readonly assetKey: string | null
  readonly seed: number
  readonly createdAt: string
  readonly settledAt: string | null
}

const COLUMNS = 'id, uid, modelId, status, error, pictureKey, assetKey, seed, createdAt, settledAt'

/** A run as the page sees it. */
export const meshViewOf = (mesh: StoredPlaygroundMesh): PlaygroundMesh => ({
  id: mesh.id,
  modelId: mesh.modelId,
  status: mesh.status,
  error: mesh.error,
  picturePath: `/api/v1/playground/meshes/${mesh.id}/picture`,
  modelPath: mesh.assetKey ? `/api/v1/playground/meshes/${mesh.id}/model` : null,
  createdAt: mesh.createdAt,
  settledAt: mesh.settledAt,
})

export class MeshRepository {
  private readonly database: D1Like

  constructor(database: D1Like) {
    this.database = database
  }

  /** An account's runs, newest first. */
  async list(uid: PlayerUid): Promise<StoredPlaygroundMesh[]> {
    const { results } = await this.database
      .prepare(
        `SELECT ${COLUMNS} FROM studioPlaygroundMeshes WHERE uid = ? ORDER BY createdAt DESC, id DESC`,
      )
      .bind(uid)
      .all<StoredPlaygroundMesh>()
    return results
  }

  async get(uid: PlayerUid, id: string): Promise<StoredPlaygroundMesh | null> {
    return this.database
      .prepare(`SELECT ${COLUMNS} FROM studioPlaygroundMeshes WHERE uid = ? AND id = ?`)
      .bind(uid, id)
      .first<StoredPlaygroundMesh>()
  }

  async add(mesh: StoredPlaygroundMesh): Promise<void> {
    await this.database
      .prepare(
        `INSERT INTO studioPlaygroundMeshes (${COLUMNS}) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .bind(
        mesh.id,
        mesh.uid,
        mesh.modelId,
        mesh.status,
        mesh.error,
        mesh.pictureKey,
        mesh.assetKey,
        mesh.seed,
        mesh.createdAt,
        mesh.settledAt,
      )
      .run()
  }

  /**
   * Move a run from `from` to its job's state: settled when the job ended, pending again (unsettled) while a failed
   * run's job runs anew; false when the run was no longer `from`.
   */
  async follow(
    id: string,
    from: 'pending' | 'failed',
    change: {
      readonly status: 'pending' | 'done' | 'failed'
      readonly error: string | null
      readonly assetKey: string | null
      readonly settledAt: string | null
    },
  ): Promise<boolean> {
    const result = await this.database
      .prepare(
        `UPDATE studioPlaygroundMeshes SET status = ?, error = ?, assetKey = ?, settledAt = ? WHERE id = ? AND status = ?`,
      )
      .bind(change.status, change.error, change.assetKey, change.settledAt, id, from)
      .run()
    return result.meta.changes === 1
  }
}
