/**
 * Brainstorming's rows in D1 (docs/specs/015-studio/brainstorming.md; migration 0080): its
 * brainstorms, the tree of queries, the ideas, and the views read from them, with its pictures,
 * pins, saved resources and words calls beside it. Raw SQL on the studio database, the way the
 * Playground's repository is. Every statement that reads or writes a row filters on the
 * operator's `uid`, so another operator's id reads as nothing.
 */

import {
  DEFAULT_GALLERY_ANGLES,
  galleryAngleCountOf,
  type GalleryAngleCount,
} from '../../../shared/brainstorm/limits'
import type { PlayerUid } from '../../../shared/kernel'
import type {
  BrainstormDetail,
  BrainstormIdea,
  BrainstormPicture,
  BrainstormSummary,
  DirectionView,
  PartName,
  PartState,
  PictureStatus,
  PictureStyle,
  QueryView,
  TrailStep,
} from '../../../shared/types/brainstorm'
import { IdeaRepository } from './ideaRepository'
import { PictureRepository } from './pictureRepository'
import { PinRepository } from './pinRepository'
import {
  currentLenses,
  DIRECTION_IDS,
  OWNED_BY,
  IDEA_COLUMNS,
  PICTURE_COLUMNS,
  PICTURE_JOIN,
  pictureViewOf,
  QUERY_COLUMNS,
  queryViewOf,
  takesOf,
  type BrainstormDatabase,
  type NewQuery,
  type PictureRow,
  type StoredBrainstorm,
  type StoredIdea,
  type StoredQuery,
} from './rows'
import { SavedRepository } from './savedRepository'
import { WordCallRepository } from './wordCallRepository'

/** The columns of a part, by its name; the name comes from a closed list, never from a request. */
const PART_COLUMNS: Record<PartName, { state: string; error: string; claimedAt: string }> = {
  directions: {
    state: 'directionsState',
    error: 'directionsError',
    claimedAt: 'directionsClaimedAt',
  },
  wide: { state: 'wideState', error: 'wideError', claimedAt: 'wideClaimedAt' },
  deep: { state: 'deepState', error: 'deepError', claimedAt: 'deepClaimedAt' },
  ideas: { state: 'ideasState', error: 'ideasError', claimedAt: 'ideasClaimedAt' },
  gallery: { state: 'galleryState', error: 'galleryError', claimedAt: 'galleryClaimedAt' },
}

/**
 * Which states a claim may start from: a first write (`idle`, `failed`, or a `writing` claim gone
 * stale), more directions (`done` only), a lens written again (`done` or `failed`), or the Gallery's next
 * angles (`grow`: any state but a fresh `writing`).
 */
export type ClaimMode = 'write' | 'more' | 'again' | 'grow'

/** A brainstorm's tree as one read sees it from a base query (blueprint A5, the words' context). */
export type QueryTree = {
  /** How many queries the brainstorm holds. */
  readonly size: number
  /** From the root to the base query, root first; empty when the base query is not in the tree. */
  readonly trail: ReadonlyArray<TrailStep>
  /** The root query's text, or null when the brainstorm has no root. */
  readonly rootText: string | null
  /** The base query's text, or null when the base query is not in the tree. */
  readonly baseText: string | null
}

/** The columns of a query read with `q.` before each, for a join. */
const JOINED_QUERY_COLUMNS = QUERY_COLUMNS.split(', ')
  .map((column) => `q.${column}`)
  .join(', ')

export class BrainstormRepository {
  private readonly database: BrainstormDatabase
  readonly pictures: PictureRepository
  readonly ideas: IdeaRepository
  readonly pins: PinRepository
  readonly saved: SavedRepository
  readonly wordCalls: WordCallRepository

  constructor(database: BrainstormDatabase) {
    this.database = database
    this.pictures = new PictureRepository(database)
    this.pins = new PinRepository(database)
    this.saved = new SavedRepository(database)
    this.ideas = new IdeaRepository(database, this.pictures, this.saved)
    this.wordCalls = new WordCallRepository(database)
  }

  // --- Brainstorms -----------------------------------------------------------------------------

  async listBrainstorms(uid: PlayerUid): Promise<BrainstormSummary[]> {
    const { results } = await this.database
      .prepare(
        'SELECT id, title, updatedAt FROM brainstorms WHERE uid = ? ORDER BY updatedAt DESC, id DESC',
      )
      .bind(uid)
      .all<BrainstormSummary>()
    return results
  }

  async countBrainstorms(uid: PlayerUid): Promise<number> {
    const row = await this.database
      .prepare('SELECT COUNT(*) AS n FROM brainstorms WHERE uid = ?')
      .bind(uid)
      .first<{ n: number }>()
    return row?.n ?? 0
  }

  async getBrainstorm(uid: PlayerUid, id: string): Promise<StoredBrainstorm | null> {
    return this.database
      .prepare(
        'SELECT id, uid, title, rootQueryId, focusQueryId, pictureStyle, pictureModelId, galleryAngles, createdAt, updatedAt FROM brainstorms WHERE uid = ? AND id = ?',
      )
      .bind(uid, id)
      .first<StoredBrainstorm>()
  }

  /** A brainstorm and its root query, written together. */
  async createBrainstorm(brainstorm: StoredBrainstorm, root: NewQuery): Promise<void> {
    await this.database.batch([
      this.database
        .prepare(
          'INSERT INTO brainstorms (id, uid, title, rootQueryId, focusQueryId, pictureStyle, pictureModelId, galleryAngles, createdAt, updatedAt) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)',
        )
        .bind(
          brainstorm.id,
          brainstorm.uid,
          brainstorm.title,
          brainstorm.rootQueryId,
          brainstorm.focusQueryId,
          brainstorm.pictureStyle,
          brainstorm.pictureModelId,
          brainstorm.galleryAngles,
          brainstorm.createdAt,
          brainstorm.updatedAt,
        ),
      this.insertQueryStatement(root),
    ])
  }

  async updateBrainstorm(
    uid: PlayerUid,
    id: string,
    change: {
      readonly pictureStyle?: PictureStyle
      readonly pictureModelId?: string | null
      readonly focusQueryId?: string
      readonly galleryAngles?: GalleryAngleCount
    },
    now: string,
  ): Promise<void> {
    const sets: string[] = ['updatedAt = ?']
    const values: (string | number | null)[] = [now]
    if (change.pictureStyle !== undefined) {
      sets.push('pictureStyle = ?')
      values.push(change.pictureStyle)
    }
    if (change.pictureModelId !== undefined) {
      sets.push('pictureModelId = ?')
      values.push(change.pictureModelId)
    }
    if (change.focusQueryId !== undefined) {
      sets.push('focusQueryId = ?')
      values.push(change.focusQueryId)
    }
    if (change.galleryAngles !== undefined) {
      sets.push('galleryAngles = ?')
      values.push(change.galleryAngles)
    }
    await this.database
      .prepare(`UPDATE brainstorms SET ${sets.join(', ')} WHERE uid = ? AND id = ?`)
      .bind(...values, uid, id)
      .run()
  }

  /**
   * Delete a brainstorm's rows from every Brainstorming table in one batch, and set its pictures'
   * queued jobs aside. Answers its pictures' ids, whose R2 objects the caller deletes.
   */
  async deleteBrainstorm(uid: PlayerUid, id: string): Promise<string[]> {
    const pictureIds = await this.pictures.pictureIdsOfBrainstorm(uid, id)
    await this.database.batch([
      ...this.pictures.supersedeStatements(uid, pictureIds),
      ...[
        'brainstormPictures',
        'brainstormIdeas',
        'brainstormPins',
        'brainstormSaved',
        'brainstormQueries',
      ].map((table) =>
        this.database
          .prepare(`DELETE FROM ${table} WHERE uid = ? AND brainstormId = ?`)
          .bind(uid, id),
      ),
      this.database.prepare('DELETE FROM brainstorms WHERE uid = ? AND id = ?').bind(uid, id),
    ])
    return pictureIds
  }

  async detailOf(brainstorm: StoredBrainstorm): Promise<BrainstormDetail> {
    const [queryCount, pins, saved] = await Promise.all([
      this.countQueries(brainstorm.uid, brainstorm.id),
      this.pins.pinsOf(brainstorm.uid, brainstorm.id),
      this.saved.savedOf(brainstorm.uid, brainstorm.id),
    ])
    return {
      id: brainstorm.id,
      title: brainstorm.title,
      rootQueryId: brainstorm.rootQueryId,
      focusQueryId: brainstorm.focusQueryId,
      pictureStyle: brainstorm.pictureStyle,
      pictureModelId: brainstorm.pictureModelId,
      galleryAngles: galleryAngleCountOf(brainstorm.galleryAngles) ?? DEFAULT_GALLERY_ANGLES,
      queryCount,
      pins,
      saved,
    }
  }

  // --- Queries ---------------------------------------------------------------------------------

  async countQueries(uid: PlayerUid, brainstormId: string): Promise<number> {
    const row = await this.database
      .prepare('SELECT COUNT(*) AS n FROM brainstormQueries WHERE uid = ? AND brainstormId = ?')
      .bind(uid, brainstormId)
      .first<{ n: number }>()
    return row?.n ?? 0
  }

  /** A query with the brainstorm it belongs to, read together in one statement. */
  async getOwnedQuery(
    uid: PlayerUid,
    id: string,
  ): Promise<{ query: StoredQuery; brainstorm: StoredBrainstorm } | null> {
    const row = await this.database
      .prepare(
        `SELECT ${JOINED_QUERY_COLUMNS}, b.title AS brainstormTitle, b.rootQueryId, b.focusQueryId, b.pictureStyle, b.pictureModelId, b.galleryAngles, b.createdAt AS brainstormCreatedAt, b.updatedAt AS brainstormUpdatedAt FROM brainstormQueries q JOIN brainstorms b ON b.id = q.brainstormId AND b.uid = q.uid WHERE q.uid = ? AND q.id = ?`,
      )
      .bind(uid, id)
      .first<
        StoredQuery &
          Pick<
            StoredBrainstorm,
            'rootQueryId' | 'focusQueryId' | 'pictureStyle' | 'pictureModelId' | 'galleryAngles'
          > & {
            brainstormTitle: string
            brainstormCreatedAt: string
            brainstormUpdatedAt: string
          }
      >()
    if (row === null) return null
    const {
      brainstormTitle,
      rootQueryId,
      focusQueryId,
      pictureStyle,
      pictureModelId,
      galleryAngles,
      brainstormCreatedAt,
      brainstormUpdatedAt,
      ...query
    } = row
    return {
      query,
      brainstorm: {
        id: query.brainstormId,
        uid: query.uid,
        title: brainstormTitle,
        rootQueryId,
        focusQueryId,
        pictureStyle,
        pictureModelId,
        galleryAngles,
        createdAt: brainstormCreatedAt,
        updatedAt: brainstormUpdatedAt,
      },
    }
  }

  async getQuery(uid: PlayerUid, id: string): Promise<StoredQuery | null> {
    return this.database
      .prepare(`SELECT ${QUERY_COLUMNS} FROM brainstormQueries WHERE uid = ? AND id = ?`)
      .bind(uid, id)
      .first<StoredQuery>()
  }

  /** A query's children: every set of directions, then the typed ones, in their order. */
  async childrenOf(uid: PlayerUid, parentId: string): Promise<StoredQuery[]> {
    const { results } = await this.database
      .prepare(
        `SELECT ${QUERY_COLUMNS} FROM brainstormQueries WHERE uid = ? AND parentId = ? ORDER BY setIndex, position, createdAt, id`,
      )
      .bind(uid, parentId)
      .all<StoredQuery>()
    return results
  }

  async insertQueries(queries: ReadonlyArray<NewQuery>): Promise<void> {
    if (queries.length === 0) return
    await this.database.batch(queries.map((query) => this.insertQueryStatement(query)))
  }

  /** A query's directions, every set, in their order (blueprint A5). */
  async directionsOf(uid: PlayerUid, parentId: string): Promise<StoredQuery[]> {
    return (await this.childrenOf(uid, parentId)).filter((child) => child.kind !== 'typed')
  }

  /**
   * Directions just written, and their part settled, in one batch: a view never sees the part
   * `done` without its directions.
   */
  async writeDirections(
    query: Pick<StoredQuery, 'uid' | 'id'>,
    directions: ReadonlyArray<NewQuery>,
  ): Promise<void> {
    await this.database.batch([
      ...directions.map((direction) => this.insertQueryStatement(direction)),
      this.settleStatement(query, 'directions', 'done', null),
    ])
  }

  /**
   * The brainstorm's tree seen from `baseId`, in one read: its size, the trail from the root to
   * the base query, and the root's and the base query's texts.
   */
  async treeOf(of: Pick<StoredQuery, 'uid' | 'brainstormId'>, baseId: string): Promise<QueryTree> {
    const { results } = await this.database
      .prepare(
        'SELECT id, parentId, title, CASE WHEN parentId IS NULL OR id = ? THEN text END AS text FROM brainstormQueries WHERE uid = ? AND brainstormId = ?',
      )
      .bind(baseId, of.uid, of.brainstormId)
      .all<{ id: string; parentId: string | null; title: string; text: string | null }>()
    const byId = new Map(results.map((row) => [row.id, row]))
    const trail: TrailStep[] = []
    let current = byId.get(baseId)
    // The tree is append-only and its queries at most `MAX_QUERIES`, so the walk ends.
    while (current !== undefined && trail.length <= byId.size) {
      trail.unshift({ id: current.id, title: current.title })
      current = current.parentId === null ? undefined : byId.get(current.parentId)
    }
    return {
      size: results.length,
      trail,
      rootText: results.find((row) => row.parentId === null)?.text ?? null,
      baseText: byId.get(baseId)?.text ?? null,
    }
  }

  /** The trail from the root to `query`, root first, `query` last. */
  async trailOf(query: StoredQuery): Promise<TrailStep[]> {
    return [...(await this.treeOf(query, query.id)).trail]
  }

  /**
   * Claim a part for writing with one conditional update (blueprint A5), so two requests never
   * write it twice. True when this request won.
   */
  async claimPart(
    query: Pick<StoredQuery, 'uid' | 'id'>,
    part: PartName,
    mode: ClaimMode,
    now: string,
    staleBefore: string,
  ): Promise<boolean> {
    const columns = PART_COLUMNS[part]
    const from =
      mode === 'more'
        ? `${columns.state} = 'done'`
        : mode === 'again'
          ? `${columns.state} IN ('done', 'failed')`
          : mode === 'grow'
            ? `${columns.state} IN ('idle', 'done', 'failed') OR (${columns.state} = 'writing' AND ${columns.claimedAt} < ?)`
            : `${columns.state} IN ('idle', 'failed') OR (${columns.state} = 'writing' AND ${columns.claimedAt} < ?)`
    const values = mode === 'write' || mode === 'grow' ? [staleBefore] : []
    const result = await this.database
      .prepare(
        `UPDATE brainstormQueries SET ${columns.state} = 'writing', ${columns.error} = NULL, ${columns.claimedAt} = ? WHERE id = ? AND uid = ? AND (${from})`,
      )
      .bind(now, query.id, query.uid, ...values)
      .run()
    return result.meta.changes === 1
  }

  /** Settle a part this request claimed. */
  async settlePart(
    query: Pick<StoredQuery, 'uid' | 'id'>,
    part: PartName,
    state: Extract<PartState, 'done' | 'failed'>,
    error: string | null,
  ): Promise<void> {
    await this.settleStatement(query, part, state, error).run()
  }

  /**
   * A base query with its trail, directions (each with its ideas), typed queries and pictures,
   * read with one round of statements run together.
   */
  async viewOf(query: StoredQuery): Promise<QueryView> {
    const [children, tree, ideas, pictures, saved] = await Promise.all([
      this.childrenOf(query.uid, query.id),
      this.treeOf(query, query.id),
      this.database
        .prepare(
          `SELECT ${IDEA_COLUMNS} FROM brainstormIdeas WHERE uid = ? AND queryId IN (${DIRECTION_IDS}) ORDER BY queryId, position`,
        )
        .bind(query.uid, query.uid, query.id)
        .all<StoredIdea>()
        .then(({ results }) => results),
      this.pictureRowsAround(query),
      this.saved.savedRefsOf(query.uid, query.brainstormId),
    ])
    const pictureById = new Map(
      pictures.map((row) => [row.id, pictureViewOf(row, saved.picture.has(row.id))]),
    )
    const ideaOf = (idea: StoredIdea): BrainstormIdea => ({
      id: idea.id,
      queryId: idea.queryId,
      position: idea.position,
      title: idea.title,
      body: idea.body,
      picture: idea.pictureId === null ? null : (pictureById.get(idea.pictureId) ?? null),
      saved: saved.idea.has(idea.id),
    })
    return {
      query: queryViewOf(query),
      trail: tree.trail,
      directions: children
        .filter((child) => child.kind !== 'typed')
        .map((direction): DirectionView => ({
          ...queryViewOf(direction),
          ideas: ideas.filter((idea) => idea.queryId === direction.id).map(ideaOf),
        })),
      typed: children.filter((child) => child.kind === 'typed').map(queryViewOf),
      pictures: currentLenses(pictures.filter((row) => row.queryId === query.id)).map(
        (row) => pictureById.get(row.id) ?? pictureViewOf(row, false),
      ),
      gallery: takesOf(pictures, query.id).map(
        (row) => pictureById.get(row.id) ?? pictureViewOf(row, false),
      ),
    }
  }

  /** The pictures of a base query and of its directions, in one statement. */
  private async pictureRowsAround(query: Pick<StoredQuery, 'uid' | 'id'>): Promise<PictureRow[]> {
    const { results } = await this.database
      .prepare(
        `SELECT ${PICTURE_COLUMNS} ${PICTURE_JOIN} WHERE ${OWNED_BY} AND p.queryId IN (SELECT ? UNION ALL ${DIRECTION_IDS}) ORDER BY p.queryId, p.slot, p.position, p.createdAt`,
      )
      .bind(query.uid, query.id, query.uid, query.id)
      .all<PictureRow>()
    return results
  }

  async pictureView(uid: PlayerUid, row: PictureRow): Promise<BrainstormPicture> {
    const saved = await this.saved.savedRefsOf(uid, row.brainstormId)
    return pictureViewOf(row, saved.picture.has(row.id))
  }

  /**
   * The states of the pictures shown with a base query: its solution pictures and the pictures of
   * its directions' ideas.
   */
  async pictureStatuses(query: Pick<StoredQuery, 'uid' | 'id'>): Promise<PictureStatus[]> {
    const rows = await this.pictureRowsAround(query)
    const shown = [
      ...currentLenses(rows.filter((row) => row.queryId === query.id)),
      ...rows.filter((row) => row.slot === 'idea'),
      ...takesOf(rows, query.id),
    ]
    return shown.map((row) => {
      const { id, state, error, imagePath } = pictureViewOf(row, false)
      return { id, state, error, imagePath }
    })
  }

  /**
   * Make `query` the brainstorm's base query and set aside the operator's queued pictures of every
   * query but it and its directions, in one batch. Answers how many were set aside.
   */
  async focus(
    brainstorm: Pick<StoredBrainstorm, 'uid' | 'id'>,
    queryId: string,
    now: string,
  ): Promise<number> {
    const [, superseded] = await this.database.batch([
      this.database
        .prepare('UPDATE brainstorms SET focusQueryId = ?, updatedAt = ? WHERE uid = ? AND id = ?')
        .bind(queryId, now, brainstorm.uid, brainstorm.id),
      this.pictures.supersedeAwayFromStatement(brainstorm.uid, queryId),
    ])
    return superseded?.meta.changes ?? 0
  }

  // --- Statements ------------------------------------------------------------------------------

  private settleStatement(
    query: Pick<StoredQuery, 'uid' | 'id'>,
    part: PartName,
    state: Extract<PartState, 'done' | 'failed'>,
    error: string | null,
  ) {
    const columns = PART_COLUMNS[part]
    return this.database
      .prepare(
        `UPDATE brainstormQueries SET ${columns.state} = ?, ${columns.error} = ?, ${columns.claimedAt} = NULL WHERE id = ? AND uid = ?`,
      )
      .bind(state, error, query.id, query.uid)
  }

  private insertQueryStatement(query: NewQuery) {
    return this.database
      .prepare(
        'INSERT INTO brainstormQueries (id, brainstormId, uid, parentId, kind, title, text, setIndex, position, createdAt) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)',
      )
      .bind(
        query.id,
        query.brainstormId,
        query.uid,
        query.parentId,
        query.kind,
        query.title,
        query.text,
        query.setIndex,
        query.position,
        query.createdAt,
      )
  }
}
