/**
 * The Playground's SVG runs in D1 (`studioPlaygroundSvgs`, migration 0089): a stored row keeps its picture's
 * run-input key and, once done, its drawing's asset key; callers read `PlaygroundSvg`, with the drawing served
 * through the Playground's own authenticated, sandboxed route (playground.md, "SVG").
 */

import type { PlayerUid } from '../../../../shared/kernel'
import type { PlaygroundSvg } from '../../../../shared/types/playground'
import type { BenchDatabase } from '../differences/benchRepository'

export type StoredPlaygroundSvg = {
  readonly id: string
  readonly uid: PlayerUid
  readonly modelId: string
  readonly temperature: number
  readonly status: PlaygroundSvg['status']
  readonly error: string | null
  /** The R2 key of its picture: the run input its worker read. */
  readonly pictureKey: string
  /** `{game}/{type}/{name}` of its drawing; the stored file is `<assetKey>/latest.svg`. */
  readonly assetKey: string | null
  readonly createdAt: string
  readonly settledAt: string | null
}

const COLUMNS =
  'id, uid, modelId, temperature, status, error, pictureKey, assetKey, createdAt, settledAt'

/** A run as callers see it. */
export const svgViewOf = (svg: StoredPlaygroundSvg): PlaygroundSvg => ({
  id: svg.id,
  modelId: svg.modelId,
  temperature: svg.temperature,
  status: svg.status,
  error: svg.error,
  drawingPath: svg.assetKey ? `/playground/api/svgs/${svg.id}/drawing` : null,
  createdAt: svg.createdAt,
  settledAt: svg.settledAt,
})

export class SvgRepository {
  private readonly database: BenchDatabase

  constructor(database: BenchDatabase) {
    this.database = database
  }

  /** An account's runs, newest first. */
  async list(uid: PlayerUid): Promise<StoredPlaygroundSvg[]> {
    const { results } = await this.database
      .prepare(
        `SELECT ${COLUMNS} FROM studioPlaygroundSvgs WHERE uid = ? ORDER BY createdAt DESC, id DESC`,
      )
      .bind(uid)
      .all<StoredPlaygroundSvg>()
    return results
  }

  async get(uid: PlayerUid, id: string): Promise<StoredPlaygroundSvg | null> {
    return this.database
      .prepare(`SELECT ${COLUMNS} FROM studioPlaygroundSvgs WHERE uid = ? AND id = ?`)
      .bind(uid, id)
      .first<StoredPlaygroundSvg>()
  }

  async add(svg: StoredPlaygroundSvg): Promise<void> {
    await this.database
      .prepare(
        `INSERT INTO studioPlaygroundSvgs (${COLUMNS}) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .bind(
        svg.id,
        svg.uid,
        svg.modelId,
        svg.temperature,
        svg.status,
        svg.error,
        svg.pictureKey,
        svg.assetKey,
        svg.createdAt,
        svg.settledAt,
      )
      .run()
  }

  /** Settle a pending run once its job is done or failed; false when it was not pending. */
  async settle(
    id: string,
    outcome: {
      readonly status: 'done' | 'failed'
      readonly error: string | null
      readonly assetKey: string | null
      readonly settledAt: string
    },
  ): Promise<boolean> {
    const result = await this.database
      .prepare(
        `UPDATE studioPlaygroundSvgs SET status = ?, error = ?, assetKey = ?, settledAt = ? WHERE id = ? AND status = 'pending'`,
      )
      .bind(outcome.status, outcome.error, outcome.assetKey, outcome.settledAt, id)
      .run()
    return result.meta.changes === 1
  }
}
