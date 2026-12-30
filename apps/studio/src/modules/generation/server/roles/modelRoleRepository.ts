/**
 * Storage of model roles (migration 0048): the global default per role and the per-game overrides.
 */

import type { D1Like } from '../../../../server/db/d1Like'
import { type JudgeRole, perJudgeRole } from '../../../../shared/types/judgeRoles'
import {
  perModelRole,
  parseModelRole,
  type ModelRole,
  type ModelRoleDefaults,
  type ModelRoleOverride,
} from '../../../../shared/types/modelRoles'

type DefaultRow = { role: string; modelId: string }
type DefaultRecordRow = { role: string; modelId: string; updatedAt: string; updatedBy: string }

/** A role's global default with when it was last set and by whom. */
export type DefaultRecord = {
  readonly modelId: string
  readonly since: string
  readonly by: string
}
type OverrideRow = { gameId: string; role: string; modelId: string }

export class ModelRoleRepository {
  private readonly database: D1Like

  constructor(database: D1Like) {
    this.database = database
  }

  async defaults(): Promise<ModelRoleDefaults> {
    const { results } = await this.database
      .prepare('SELECT role, modelId FROM studioModelRoleDefaults')
      .all<DefaultRow>()
    const chosen = new Map(results.map((row) => [row.role, row.modelId]))
    return perModelRole((role) => chosen.get(role) ?? null)
  }

  /** Each role's global default with when it was last set, or null without one. */
  async defaultRecords(): Promise<Record<ModelRole, DefaultRecord | null>> {
    const { results } = await this.database
      .prepare('SELECT role, modelId, updatedAt, updatedBy FROM studioModelRoleDefaults')
      .all<DefaultRecordRow>()
    const chosen = new Map(results.map((row) => [row.role, row]))
    return perModelRole((role) => {
      const row = chosen.get(role)
      return row ? { modelId: row.modelId, since: row.updatedAt, by: row.updatedBy } : null
    })
  }

  /** The judge of each subject with when it was chosen, or null without one. */
  async judges(): Promise<Record<JudgeRole, DefaultRecord | null>> {
    const { results } = await this.database
      .prepare(
        `SELECT role, modelId, updatedAt, updatedBy FROM studioModelRoleDefaults
         WHERE role IN ('judge_sound', 'judge_music')`,
      )
      .all<DefaultRecordRow>()
    return perJudgeRole((role) => {
      const row = results.find((one) => one.role === role)
      return row ? { modelId: row.modelId, since: row.updatedAt, by: row.updatedBy } : null
    })
  }

  async overrides(gameId?: string): Promise<ModelRoleOverride[]> {
    const statement =
      gameId === undefined
        ? this.database.prepare(
            'SELECT gameId, role, modelId FROM studioModelRoleOverrides ORDER BY gameId, role',
          )
        : this.database
            .prepare(
              'SELECT gameId, role, modelId FROM studioModelRoleOverrides WHERE gameId = ? ORDER BY role',
            )
            .bind(gameId)
    const { results } = await statement.all<OverrideRow>()
    return results.flatMap((row) => {
      const role = parseModelRole(row.role)
      return role === null ? [] : [{ gameId: row.gameId, role, modelId: row.modelId }]
    })
  }

  async setDefault(
    role: ModelRole | JudgeRole,
    modelId: string,
    by: string,
    now: string,
  ): Promise<void> {
    await this.database
      .prepare(
        `INSERT INTO studioModelRoleDefaults (role, modelId, updatedAt, updatedBy) VALUES (?, ?, ?, ?)
         ON CONFLICT (role) DO UPDATE SET modelId = excluded.modelId,
           updatedAt = excluded.updatedAt, updatedBy = excluded.updatedBy`,
      )
      .bind(role, modelId, now, by)
      .run()
  }

  /** Set a game's model for a role, or clear it (null: the game follows the global default). */
  async setOverride(
    gameId: string,
    role: ModelRole,
    modelId: string | null,
    by: string,
    now: string,
  ): Promise<void> {
    if (modelId === null) {
      await this.database
        .prepare('DELETE FROM studioModelRoleOverrides WHERE gameId = ? AND role = ?')
        .bind(gameId, role)
        .run()
      return
    }
    await this.database
      .prepare(
        `INSERT INTO studioModelRoleOverrides (gameId, role, modelId, updatedAt, updatedBy)
         VALUES (?, ?, ?, ?, ?)
         ON CONFLICT (gameId, role) DO UPDATE SET modelId = excluded.modelId,
           updatedAt = excluded.updatedAt, updatedBy = excluded.updatedBy`,
      )
      .bind(gameId, role, modelId, now, by)
      .run()
  }
}
