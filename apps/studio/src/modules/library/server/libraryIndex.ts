// The Library's index (information-architecture.md, Library): one read over the records each way of making keeps
// (Make's pictures, drawings and 3D models, songs, sounds) and the queue's runs no record claims (apps and agents),
// so every finished asset shows once, with its maker, newest first. Brainstorm's pictures are private to their maker
// (brainstorming.md) and never join it.
import { BRAINSTORM_GAME_ID, WARM_UP_GAME_ID } from '../../../shared/brainstorm/limits'
import { LIBRARY_KINDS, type LibraryItem, type LibraryKind } from '../../../shared/library'
import { BENCH_JOB_GAME_ID } from '../../../shared/types/bench'
import { PLAYGROUND_PROJECT_ID } from '../../../shared/types/playground'
import { VERIFICATION_GAME_ID } from '../../generation/server/verification/liveCheck'

/** Projects whose runs check machines and models; nobody made them. */
const SYSTEM_PROJECTS = [BENCH_JOB_GAME_ID, WARM_UP_GAME_ID, VERIFICATION_GAME_ID] as const

/** Where an asset's bytes are: a whole key, or an asset name whose `latest.*` holds them. */
export type StoredFile = { readonly key: string; readonly latest: boolean }

/** An item as the index finds it: what the page shows, and where its file and face are kept. */
export type IndexedItem = {
  readonly item: Omit<LibraryItem, 'file' | 'face'>
  readonly file: StoredFile
  readonly face: StoredFile | null
  /** Whether the face is a picture its maker put in, theirs alone to see (playground.md). */
  readonly faceIsPrivate: boolean
}

/** The columns every source answers, in this order (`made`). */
type MadeRow = {
  readonly id: string
  readonly kind: LibraryKind
  readonly title: string | null
  readonly prompt: string | null
  readonly uid: string | null
  readonly project: string
  readonly model: string | null
  readonly runId: string | null
  readonly madeAt: string
  readonly fileKey: string
  readonly fileLatest: 0 | 1
  readonly faceKey: string | null
  readonly faceLatest: 0 | 1
}

type Row = MadeRow & {
  readonly makerName: string | null
  readonly makerEmail: string | null
  readonly machine: string | null
}

const iso = (column: string) => `strftime('%Y-%m-%dT%H:%M:%fZ', ${column})`

/** A way of making, read as `made` rows; `rowId` names its row id for a read of one. */
type Source = { readonly name: string; readonly rowId: string; readonly select: string }

/** The asset name a finished queue job stored its file under. */
const jobAsset = (job: string) => `${job}.gameId || '/' || ${job}.kind || '/' || ${job}.id`

/**
 * A record catches up with its queue job only when its maker’s page reads it; until then the job’s own done state
 * and file stand in. Joined only for a record still waiting, and only to a job that stored a file.
 */
const doneJob = (job: string, id: string, waiting: string) =>
  `LEFT JOIN graphicsJobs ${job} ON ${job}.id = ${id} AND ${waiting}
     AND ${job}.status = 'done' AND ${job}.resultExt IS NOT NULL`

/** Each WHERE is one parenthesised condition, so a read of one row can add `AND <rowId> = ?`. */
const SOURCES: ReadonlyArray<Source> = [
  {
    // An edit waits ('landed') for its page to blend the frame into the picture: only the record has the picture.
    // An upload is what its maker put in, not something they made.
    name: 'picture',
    rowId: 'i.id',
    select: `SELECT 'picture.' || i.id, 'picture', i.prompt, i.prompt, i.uid, '${PLAYGROUND_PROJECT_ID}', i.modelId, i.runId,
      ${iso('i.createdAt')}, coalesce(i.assetKey, ${jobAsset('j')}), 1, coalesce(i.assetKey, ${jobAsset('j')}), 1
      FROM studioPlaygroundImages i ${doneJob('j', 'i.runId', "i.status = 'pending' AND i.origin <> 'edit'")}
      WHERE i.origin <> 'upload' AND ((i.status = 'done' AND i.assetKey IS NOT NULL) OR j.id IS NOT NULL)`,
  },
  {
    name: 'drawing',
    rowId: 'd.id',
    select: `SELECT 'drawing.' || d.id, 'drawing', NULL, NULL, d.uid, '${PLAYGROUND_PROJECT_ID}', d.modelId, d.id,
      ${iso('d.createdAt')}, coalesce(d.assetKey, ${jobAsset('j')}), 1, coalesce(d.assetKey, ${jobAsset('j')}), 1
      FROM studioPlaygroundSvgs d ${doneJob('j', 'd.id', "d.status = 'pending'")}
      WHERE ((d.status = 'done' AND d.assetKey IS NOT NULL) OR j.id IS NOT NULL)`,
  },
  {
    name: 'model',
    rowId: 'm.id',
    select: `SELECT 'model.' || m.id, 'model', NULL, NULL, m.uid, '${PLAYGROUND_PROJECT_ID}', m.modelId, m.id,
      ${iso('m.createdAt')}, coalesce(m.assetKey, ${jobAsset('j')}), 1, m.pictureKey, 0
      FROM studioPlaygroundMeshes m ${doneJob('j', 'm.id', "m.status = 'pending'")}
      WHERE ((m.status = 'done' AND m.assetKey IS NOT NULL) OR j.id IS NOT NULL)`,
  },
  {
    // A song’s cover is its own run; until the song catches up with it, the cover run’s file stands in.
    name: 'song',
    rowId: 's.id',
    select: `SELECT 'song.' || s.id, 'song', coalesce(s.title, s.prompt), s.prompt, s.createdBy, s.game, s.model, s.id,
      ${iso('s.createdAt')}, coalesce(s.assetKey, ${jobAsset('j')} || '/latest.' || j.resultExt), 0,
      coalesce(s.coverKey, ${jobAsset('c')}), 1
      FROM studioMusicJobs s ${doneJob('j', 's.id', "s.status NOT IN ('done', 'failed')")}
      ${doneJob('c', 's.coverRunId', 's.coverKey IS NULL')}
      WHERE ((s.status = 'done' AND s.assetKey IS NOT NULL) OR j.id IS NOT NULL)`,
  },
  {
    name: 'sound',
    rowId: 'x.id',
    select: `SELECT 'sound.' || x.id, 'sound', x.prompt, x.prompt, x.createdBy, x.game, x.model, x.id,
      ${iso('x.createdAt')}, coalesce(x.assetKey, ${jobAsset('j')} || '/latest.' || j.resultExt), 0, NULL, 0
      FROM studioSfxJobs x ${doneJob('j', 'x.id', "x.status NOT IN ('done', 'failed')")}
      WHERE ((x.status = 'done' AND x.assetKey IS NOT NULL) OR j.id IS NOT NULL)`,
  },
  {
    // A run no maker's record claims: an app's or an agent's, or one whose record is gone.
    name: 'run',
    rowId: 'r.id',
    select: `SELECT 'run.' || r.id,
      CASE r.kind WHEN 'svg' THEN 'drawing' WHEN 'mesh' THEN 'model' WHEN 'music' THEN 'song'
        WHEN 'sound' THEN 'sound' ELSE 'picture' END,
      r.prompt, r.prompt, NULL, r.gameId, r.model, r.id,
      ${iso('coalesce(r.completedAt, r.updatedAt)')},
      r.gameId || '/' || r.kind || '/' || r.id || '/latest.' || r.resultExt, 0,
      CASE WHEN r.kind IN ('image', 'edit', 'svg')
        THEN r.gameId || '/' || r.kind || '/' || r.id || '/latest.' || r.resultExt END, 0
      FROM graphicsJobs r
      WHERE r.status = 'done' AND r.resultExt IS NOT NULL
        AND r.kind IN ('image', 'edit', 'svg', 'mesh', 'music', 'sound')
        AND r.gameId NOT IN (${SYSTEM_PROJECTS.map((project) => `'${project}'`).join(', ')})
        AND r.gameId <> '${BRAINSTORM_GAME_ID}' -- private to its maker
        AND r.id NOT IN (SELECT runId FROM studioPlaygroundImages WHERE runId IS NOT NULL)
        AND r.id NOT IN (SELECT id FROM studioPlaygroundSvgs)
        AND r.id NOT IN (SELECT id FROM studioPlaygroundMeshes)
        AND r.id NOT IN (SELECT id FROM studioMusicJobs)
        AND r.id NOT IN (SELECT coverRunId FROM studioMusicJobs WHERE coverRunId IS NOT NULL)
        AND r.id NOT IN (SELECT id FROM studioSfxJobs)`,
  },
]

/** D1 refuses a compound SELECT of more than five terms; the sources are read in groups of this many. */
const TERMS_PER_COMPOUND = 4

/** Every source's rows as one compound, nested so that no compound passes D1's limit. */
const madeOf = (selects: ReadonlyArray<string>): string =>
  selects.length <= TERMS_PER_COMPOUND
    ? selects.join('\n UNION ALL \n')
    : Array.from(
        { length: Math.ceil(selects.length / TERMS_PER_COMPOUND) },
        (_, group) =>
          `SELECT * FROM (${selects
            .slice(group * TERMS_PER_COMPOUND, (group + 1) * TERMS_PER_COMPOUND)
            .join('\n UNION ALL \n')})`,
      ).join('\n UNION ALL \n')

/** A 3D model’s face is the picture its maker gave for it, often a photograph of their own. */
const PRIVATE_FACES = 'model.'

const MADE_COLUMNS =
  'id, kind, title, prompt, uid, project, model, runId, madeAt, fileKey, fileLatest, faceKey, faceLatest'

const read = (made: string, where: string) => `
  WITH made (${MADE_COLUMNS}) AS (${made})
  SELECT made.*, nullif(u.name, '') AS makerName, u.email AS makerEmail,
    (SELECT coalesce(j.claimedBy, j.lastWorkerId) FROM graphicsJobs j WHERE j.id = made.runId LIMIT 1) AS machine
  FROM made LEFT JOIN user u ON u.id = made.uid
  ${where}`

/** What the Library is asked for: a kind, words, and where the page starts. */
export type LibraryQuery = {
  readonly kind: LibraryKind | null
  readonly words: string
  readonly after: Cursor | null
  readonly limit: number
}

/** Where a page starts: after the item made at `madeAt` with `id` (newest first, then by id). */
export type Cursor = { readonly madeAt: string; readonly id: string }

const ISO_INSTANT = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/

export const Cursor = {
  encode: (cursor: Cursor): string => btoa(`${cursor.madeAt}|${cursor.id}`),
  /** The cursor a page handed out, or null when `text` is not one. */
  decode: (text: string): Cursor | null => {
    let plain: string
    try {
      plain = atob(text)
    } catch {
      return null
    }
    const bar = plain.indexOf('|')
    const madeAt = plain.slice(0, bar)
    const id = plain.slice(bar + 1)
    return bar > 0 && ISO_INSTANT.test(madeAt) && id !== '' ? { madeAt, id } : null
  },
} as const

export const isLibraryKind = (text: string): text is LibraryKind =>
  LIBRARY_KINDS.some((kind) => kind === text)

/** The asset name of a stored file: the name itself, or the key without its file name. */
const assetOf = (file: StoredFile): string =>
  file.latest ? file.key : file.key.slice(0, file.key.lastIndexOf('/'))

/** A member without a name goes by their e-mail’s name, as development sign-in names one. */
const nameOf = (email: string): string => email.slice(0, email.indexOf('@')) || email

const indexedOf = (row: Row): IndexedItem => {
  const file = { key: row.fileKey, latest: row.fileLatest === 1 }
  return {
    item: {
      id: row.id,
      kind: row.kind,
      title: row.title,
      prompt: row.prompt,
      maker:
        row.uid && row.makerEmail
          ? { id: row.uid, name: row.makerName ?? nameOf(row.makerEmail) }
          : null,
      project: row.project,
      model: row.model,
      machine: row.machine,
      madeAt: row.madeAt,
      asset: assetOf(file),
    },
    file,
    face: row.faceKey ? { key: row.faceKey, latest: row.faceLatest === 1 } : null,
    faceIsPrivate: row.id.startsWith(PRIVATE_FACES),
  }
}

export class LibraryIndex {
  private readonly db: D1Database

  constructor(db: D1Database) {
    this.db = db
  }

  /** One page of the team's finished assets, newest first. */
  async page(query: LibraryQuery): Promise<{ items: IndexedItem[]; next: Cursor | null }> {
    const conditions: string[] = []
    const values: unknown[] = []
    if (query.kind) {
      conditions.push('made.kind = ?')
      values.push(query.kind)
    }
    const words = query.words.trim().toLowerCase()
    if (words !== '') {
      conditions.push(`instr(lower(coalesce(made.title, '') || ' ' || coalesce(made.prompt, '') || ' ' ||
        made.project || ' ' || coalesce(made.model, '') || ' ' || coalesce(u.name, '') || ' ' ||
        coalesce(u.email, '')), ?) > 0`)
      values.push(words)
    }
    if (query.after) {
      conditions.push('(made.madeAt < ? OR (made.madeAt = ? AND made.id < ?))')
      values.push(query.after.madeAt, query.after.madeAt, query.after.id)
    }
    const where = conditions.length > 0 ? `WHERE ${conditions.join(' AND ')}` : ''
    const made = madeOf(SOURCES.map((source) => source.select))
    const { results } = await this.db
      .prepare(`${read(made, where)} ORDER BY made.madeAt DESC, made.id DESC LIMIT ?`)
      .bind(...values, query.limit + 1)
      .all<Row>()
    const items = results.slice(0, query.limit).map(indexedOf)
    const last = items.at(-1)
    return {
      items,
      next:
        results.length > query.limit && last
          ? { madeAt: last.item.madeAt, id: last.item.id }
          : null,
    }
  }

  /** One finished asset by its id, or null when there is none. */
  async find(id: string): Promise<IndexedItem | null> {
    const dot = id.indexOf('.')
    const source = SOURCES.find((each) => each.name === id.slice(0, dot))
    if (!source) return null
    const row = await this.db
      .prepare(read(`${source.select} AND ${source.rowId} = ?`, ''))
      .bind(id.slice(dot + 1))
      .first<Row>()
    return row ? indexedOf(row) : null
  }
}
