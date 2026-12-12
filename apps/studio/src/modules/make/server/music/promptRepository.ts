/**
 * Music prompts in D1 (docs/specs/015-studio/music-and-sfx.md, "Music prompts"): the row holds the
 * latest revision, `studioMusicPromptRevisions` every one.
 */

import {
  musicPromptChanged,
  type CheckedMusicPrompt,
  type MusicPrompt,
  type MusicPromptRevision,
  type MusicPromptStatus,
} from '../../../../shared/musicPrompts/musicPrompt'

type PromptDatabase = Pick<D1Database, 'prepare'>

const COLUMNS =
  'id, game, trackName, title, use, style, lyrics, exclude, notes, revision, status, statusRevision, updatedAt, updatedBy'

const REVISION_COLUMNS =
  'revision, title, use, style, lyrics, exclude, notes, actorLabel, createdAt'

export type PromptEdit =
  | { readonly kind: 'edited'; readonly prompt: MusicPrompt }
  | { readonly kind: 'unchanged'; readonly prompt: MusicPrompt }
  | { readonly kind: 'stale'; readonly revision: number }
  | { readonly kind: 'trackTaken' }

export class MusicPromptRepository {
  private readonly database: PromptDatabase

  constructor(database: PromptDatabase) {
    this.database = database
  }

  /** A game's prompts: lobby, match, tension, then by title. */
  async list(game: string): Promise<MusicPrompt[]> {
    const { results } = await this.database
      .prepare(
        `SELECT ${COLUMNS} FROM studioMusicPrompts WHERE game = ?
         ORDER BY CASE use WHEN 'lobby' THEN 0 WHEN 'match' THEN 1 ELSE 2 END, title COLLATE NOCASE, id`,
      )
      .bind(game)
      .all<MusicPrompt>()
    return results
  }

  async get(id: string): Promise<MusicPrompt | null> {
    return this.database
      .prepare(`SELECT ${COLUMNS} FROM studioMusicPrompts WHERE id = ?`)
      .bind(id)
      .first<MusicPrompt>()
  }

  /** A new prompt at revision 1, or null when the game already has its track name. */
  async create(
    game: string,
    draft: CheckedMusicPrompt,
    actorLabel: string,
  ): Promise<MusicPrompt | null> {
    if (await this.trackTaken(game, draft.trackName, null)) return null
    const id = crypto.randomUUID()
    await this.database
      .prepare(
        `INSERT INTO studioMusicPrompts (id, game, trackName, title, use, style, lyrics, exclude, notes, updatedBy)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .bind(
        id,
        game,
        draft.trackName,
        draft.title,
        draft.use,
        draft.style,
        draft.lyrics,
        draft.exclude,
        draft.notes,
        actorLabel,
      )
      .run()
    await this.recordRevision(id, 1, draft, actorLabel)
    return this.get(id)
  }

  /** `draft` as the next revision of `current`, edited from revision `from`. */
  async edit(
    current: MusicPrompt,
    draft: CheckedMusicPrompt,
    from: number,
    actorLabel: string,
  ): Promise<PromptEdit> {
    if (from !== current.revision) return { kind: 'stale', revision: current.revision }
    if (!musicPromptChanged(current, draft)) return { kind: 'unchanged', prompt: current }
    if (await this.trackTaken(current.game, draft.trackName, current.id)) {
      return { kind: 'trackTaken' }
    }
    const next = current.revision + 1
    // Only the revision it was edited from moves on, so a concurrent edit cannot both land.
    const { meta } = await this.database
      .prepare(
        `UPDATE studioMusicPrompts
         SET trackName = ?, title = ?, use = ?, style = ?, lyrics = ?, exclude = ?, notes = ?,
             revision = ?, updatedBy = ?, updatedAt = datetime('now')
         WHERE id = ? AND revision = ?`,
      )
      .bind(
        draft.trackName,
        draft.title,
        draft.use,
        draft.style,
        draft.lyrics,
        draft.exclude,
        draft.notes,
        next,
        actorLabel,
        current.id,
        from,
      )
      .run()
    if (meta.changes === 0) {
      const latest = await this.get(current.id)
      return { kind: 'stale', revision: latest?.revision ?? current.revision }
    }
    await this.recordRevision(current.id, next, draft, actorLabel)
    const prompt = await this.get(current.id)
    return prompt ? { kind: 'edited', prompt } : { kind: 'stale', revision: next }
  }

  /** Sets `status` at the prompt's current revision. */
  async setStatus(id: string, status: MusicPromptStatus): Promise<MusicPrompt | null> {
    await this.database
      .prepare(
        `UPDATE studioMusicPrompts SET status = ?, statusRevision = revision, updatedAt = datetime('now')
         WHERE id = ?`,
      )
      .bind(status, id)
      .run()
    return this.get(id)
  }

  /** Every revision, newest first. */
  async revisions(id: string): Promise<MusicPromptRevision[]> {
    const { results } = await this.database
      .prepare(
        `SELECT ${REVISION_COLUMNS} FROM studioMusicPromptRevisions WHERE promptId = ? ORDER BY revision DESC`,
      )
      .bind(id)
      .all<MusicPromptRevision>()
    return results
  }

  /** Deletes a prompt and its revisions. */
  async delete(id: string): Promise<void> {
    await this.database
      .prepare('DELETE FROM studioMusicPromptRevisions WHERE promptId = ?')
      .bind(id)
      .run()
    await this.database.prepare('DELETE FROM studioMusicPrompts WHERE id = ?').bind(id).run()
  }

  private async trackTaken(game: string, trackName: string, except: string | null) {
    const row = await this.database
      .prepare('SELECT id FROM studioMusicPrompts WHERE game = ? AND trackName = ? AND id IS NOT ?')
      .bind(game, trackName, except)
      .first<{ id: string }>()
    return row !== null
  }

  private async recordRevision(
    id: string,
    revision: number,
    draft: CheckedMusicPrompt,
    actorLabel: string,
  ) {
    await this.database
      .prepare(
        `INSERT INTO studioMusicPromptRevisions (promptId, revision, title, use, style, lyrics, exclude, notes, actorLabel)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .bind(
        id,
        revision,
        draft.title,
        draft.use,
        draft.style,
        draft.lyrics,
        draft.exclude,
        draft.notes,
        actorLabel,
      )
      .run()
  }
}
