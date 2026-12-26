// The Library's index (information-architecture.md, Library): the records each way of making keeps (Make's pictures,
// drawings and 3D models, songs, sounds) and the queue's runs of apps and agents, so every finished asset shows once,
// with its maker, newest first. Each source walks its own index from where the page starts and stops when the page is
// full (migration 0021), so a page costs what it shows. Brainstorm's pictures are private to their maker
// (brainstorming.md) and never join it, as no run of a private project does. The owner's projects show to the owner.
import { OwnersProjects } from '../../../server/storage/ownersProjects'
import { PRIVATE_PROJECTS } from '../../../server/storage/privateAssets'
import { BRAINSTORM_GAME_ID, WARM_UP_GAME_ID } from '../../../shared/brainstorm/limits'
import {
  LIBRARY_KINDS,
  type LibraryItem,
  type LibraryKind,
  takesPoster,
} from '../../../shared/library'
import type { Role } from '../../../shared/roles'
import { personName } from '../../../shared/team'
import { BENCH_JOB_GAME_ID } from '../../../shared/types/bench'
import { PLAYGROUND_PROJECT_ID } from '../../../shared/types/playground'
import { VERIFICATION_GAME_ID } from '../../generation/server/verification/liveCheck'

/**
 * Projects whose runs are not listed as runs: a Playground run shows by its maker's record, a Brainstorm run is its
 * maker's alone, and the others check machines and models. In this order, as `graphicsJobsLibraryRuns` names them.
 */
const UNLISTED_PROJECTS = [
  PLAYGROUND_PROJECT_ID,
  BRAINSTORM_GAME_ID,
  BENCH_JOB_GAME_ID,
  WARM_UP_GAME_ID,
  VERIFICATION_GAME_ID,
] as const

/** Where an asset's bytes are: a whole key, or an asset name whose `latest.*` holds them. */
export type StoredFile = { readonly key: string; readonly latest: boolean }

/** An item as the index finds it: what the page shows, and where its file and face are kept. */
export type IndexedItem = {
  readonly item: Omit<LibraryItem, 'file' | 'face'>
  readonly file: StoredFile
  readonly face: StoredFile | null
  /**
   * Whose picture the face is: the asset’s own, one kept of it (`poster`), or one its maker put in (`source`), theirs
   * alone to see (playground.md).
   */
  readonly faceOf: 'asset' | 'poster' | 'source'
}

type Row = {
  readonly id: string
  readonly kind: LibraryKind
  readonly title: string | null
  readonly prompt: string | null
  readonly uid: string | null
  readonly makerName: string | null
  readonly makerEmail: string | null
  readonly project: string
  readonly model: string | null
  readonly machine: string | null
  readonly madeAt: string
  readonly fileKey: string
  readonly fileLatest: 0 | 1
  readonly faceKey: string | null
  readonly faceLatest: 0 | 1
  readonly width: number | null
  readonly height: number | null
  readonly hasPoster: 0 | 1
}

/** A way of making: how its records read as items, each field an SQL expression. */
type Source = {
  readonly name: string
  readonly table: string
  /** Its index in the order pages are read in (migration 0021). */
  readonly newest: string
  /** The same for one maker's records (migration 0022); null when its records have no maker. */
  readonly newestByMaker: string | null
  readonly joins: string
  /** Which of its records are finished assets. */
  readonly finished: string
  readonly rowId: string
  readonly kind: string
  /** The kinds its records can be; a page of another kind skips it. */
  readonly kinds: ReadonlyArray<LibraryKind>
  readonly title: string
  readonly prompt: string
  readonly uid: string
  readonly project: string
  readonly model: string
  /** The queue job that ran it. */
  readonly runId: string
  /** The very expression its index holds, so a page walks the index in order. */
  readonly madeAt: string
  readonly fileKey: string
  readonly fileLatest: 0 | 1
  readonly faceKey: string
  /** 1 or 0, or an SQL expression that answers one, for a source whose face is its own or one kept of it. */
  readonly faceLatest: 0 | 1 | string
  /** The face's size, where the record keeps one. */
  readonly size?: { readonly width: string; readonly height: string }
  /** Whether a picture of it was kept (`assetPoster`), for a source with 3D models or pictures. */
  readonly hasPoster?: string
}

const sqlList = (words: ReadonlyArray<string>): string =>
  words.map((word) => `'${word}'`).join(', ')

const iso = (column: string) => `strftime('%Y-%m-%dT%H:%M:%fZ', ${column})`

/** The asset name a finished queue job stored its file under. */
const jobAsset = (job: string) => `${job}.gameId || '/' || ${job}.kind || '/' || ${job}.id`

/** The key of the file a finished queue job stored. */
const jobFile = (job: string) => `${jobAsset(job)} || '/latest.' || ${job}.resultExt`

/**
 * A record catches up with its queue job only when its maker’s page reads it; until then the job’s own done state
 * and file stand in. Joined only for a record still waiting, and only to a job that stored a file.
 */
const doneJob = (job: string, id: string, waiting: string) =>
  `LEFT JOIN graphicsJobs ${job} ON ${job}.id = ${id} AND ${waiting}
     AND ${job}.status = 'done' AND ${job}.resultExt IS NOT NULL`

/** The picture kept of an asset (migration 0023): a 3D model as its viewer drew it, or a picture made small. */
const posterOf = (asset: string) => `LEFT JOIN assetPoster p ON p.asset = ${asset}`
const POSTER_SIZE = { width: 'p.width', height: 'p.height' } as const
const HAS_POSTER = 'p.asset IS NOT NULL'
/** A kept picture has a whole key; a picture's own file is its asset's `latest.*`. */
const LATEST_UNLESS_KEPT = 'p.asset IS NULL'

const PLAYGROUND = `'${PLAYGROUND_PROJECT_ID}'`

const SOURCES: ReadonlyArray<Source> = [
  {
    // An edit waits ('landed') for its page to blend the frame into the picture: only the record has the picture.
    // An upload is what its maker put in, not something they made.
    name: 'picture',
    table: 'studioPlaygroundImages i',
    newest: 'studioPlaygroundImagesNewest',
    newestByMaker: 'studioPlaygroundImagesByMaker',
    joins: `${doneJob('j', 'i.runId', "i.status = 'pending' AND i.origin <> 'edit'")}
      ${posterOf(`coalesce(i.assetKey, ${jobAsset('j')})`)}`,
    finished: `i.origin <> 'upload' AND ((i.status = 'done' AND i.assetKey IS NOT NULL) OR j.id IS NOT NULL)`,
    rowId: 'i.id',
    kind: `'picture'`,
    kinds: ['picture'],
    title: 'i.prompt',
    prompt: 'i.prompt',
    uid: 'i.uid',
    project: PLAYGROUND,
    model: 'i.modelId',
    runId: 'i.runId',
    madeAt: iso('i.createdAt'),
    fileKey: `coalesce(i.assetKey, ${jobAsset('j')})`,
    fileLatest: 1,
    faceKey: `coalesce(p.posterKey, i.assetKey, ${jobAsset('j')})`,
    faceLatest: LATEST_UNLESS_KEPT,
    size: { width: 'i.width', height: 'i.height' },
    hasPoster: HAS_POSTER,
  },
  {
    name: 'drawing',
    table: 'studioPlaygroundSvgs d',
    newest: 'studioPlaygroundSvgsNewest',
    newestByMaker: 'studioPlaygroundSvgsByMaker',
    joins: doneJob('j', 'd.id', "d.status = 'pending'"),
    finished: `((d.status = 'done' AND d.assetKey IS NOT NULL) OR j.id IS NOT NULL)`,
    rowId: 'd.id',
    kind: `'drawing'`,
    kinds: ['drawing'],
    title: 'NULL',
    prompt: 'NULL',
    uid: 'd.uid',
    project: PLAYGROUND,
    model: 'd.modelId',
    runId: 'd.id',
    madeAt: iso('d.createdAt'),
    fileKey: `coalesce(d.assetKey, ${jobAsset('j')})`,
    fileLatest: 1,
    faceKey: `coalesce(d.assetKey, ${jobAsset('j')})`,
    faceLatest: 1,
  },
  {
    name: 'model',
    table: 'studioPlaygroundMeshes m',
    newest: 'studioPlaygroundMeshesNewest',
    newestByMaker: 'studioPlaygroundMeshesByMaker',
    joins: `${doneJob('j', 'm.id', "m.status = 'pending'")}
      ${posterOf(`coalesce(m.assetKey, ${jobAsset('j')})`)}`,
    finished: `((m.status = 'done' AND m.assetKey IS NOT NULL) OR j.id IS NOT NULL)`,
    rowId: 'm.id',
    kind: `'model'`,
    kinds: ['model'],
    title: 'NULL',
    prompt: 'NULL',
    uid: 'm.uid',
    project: PLAYGROUND,
    model: 'm.modelId',
    runId: 'm.id',
    madeAt: iso('m.createdAt'),
    fileKey: `coalesce(m.assetKey, ${jobAsset('j')})`,
    fileLatest: 1,
    faceKey: 'coalesce(p.posterKey, m.pictureKey)',
    faceLatest: 0,
    size: POSTER_SIZE,
    hasPoster: HAS_POSTER,
  },
  {
    // A song’s cover is its own run; until the song catches up with it, the cover run’s file stands in.
    name: 'song',
    table: 'studioMusicJobs s',
    newest: 'studioMusicJobsNewest',
    newestByMaker: 'studioMusicJobsByMaker',
    joins: `${doneJob('j', 's.id', "s.status NOT IN ('done', 'failed')")}
      ${doneJob('c', 's.coverRunId', 's.coverKey IS NULL')}`,
    finished: `((s.status = 'done' AND s.assetKey IS NOT NULL) OR j.id IS NOT NULL)`,
    rowId: 's.id',
    kind: `'song'`,
    kinds: ['song'],
    title: 'coalesce(s.title, s.prompt)',
    prompt: 's.prompt',
    uid: 's.createdBy',
    project: 's.game',
    model: 's.model',
    runId: 's.id',
    madeAt: iso('s.createdAt'),
    fileKey: `coalesce(s.assetKey, ${jobFile('j')})`,
    fileLatest: 0,
    faceKey: `coalesce(s.coverKey, ${jobAsset('c')})`,
    faceLatest: 1,
  },
  {
    name: 'sound',
    table: 'studioSfxJobs x',
    newest: 'studioSfxJobsNewest',
    newestByMaker: 'studioSfxJobsByMaker',
    joins: doneJob('j', 'x.id', "x.status NOT IN ('done', 'failed')"),
    finished: `((x.status = 'done' AND x.assetKey IS NOT NULL) OR j.id IS NOT NULL)`,
    rowId: 'x.id',
    kind: `'sound'`,
    kinds: ['sound'],
    title: 'x.prompt',
    prompt: 'x.prompt',
    uid: 'x.createdBy',
    project: 'x.game',
    model: 'x.model',
    runId: 'x.id',
    madeAt: iso('x.createdAt'),
    fileKey: `coalesce(x.assetKey, ${jobFile('j')})`,
    fileLatest: 0,
    faceKey: 'NULL',
    faceLatest: 0,
  },
  {
    // A run an app or an agent queued. A song’s, a sound’s and a cover’s run show by the song or the sound.
    name: 'run',
    table: 'graphicsJobs r',
    newest: 'graphicsJobsLibraryRuns',
    newestByMaker: null,
    joins: posterOf(jobAsset('r')),
    finished: `r.status = 'done' AND r.resultExt IS NOT NULL
      AND r.gameId NOT IN (${sqlList(UNLISTED_PROJECTS)})
      AND r.gameId NOT IN (${sqlList(PRIVATE_PROJECTS)})
      AND r.kind IN ('image', 'edit', 'svg', 'mesh', 'music', 'sound')
      AND NOT EXISTS (SELECT 1 FROM studioMusicJobs WHERE id = r.id)
      AND NOT EXISTS (SELECT 1 FROM studioSfxJobs WHERE id = r.id)
      AND NOT EXISTS (SELECT 1 FROM studioMusicJobs WHERE coverRunId = r.id)`,
    rowId: 'r.id',
    kind: `CASE r.kind WHEN 'svg' THEN 'drawing' WHEN 'mesh' THEN 'model' WHEN 'music' THEN 'song'
      WHEN 'sound' THEN 'sound' ELSE 'picture' END`,
    kinds: LIBRARY_KINDS,
    title: 'r.prompt',
    prompt: 'r.prompt',
    uid: 'NULL',
    project: 'r.gameId',
    model: 'r.model',
    runId: 'r.id',
    madeAt: iso('coalesce(r.completedAt, r.updatedAt)'),
    fileKey: jobFile('r'),
    fileLatest: 0,
    faceKey: `coalesce(p.posterKey, CASE WHEN r.kind IN ('image', 'edit', 'svg') THEN ${jobFile('r')} END)`,
    faceLatest: 0,
    size: POSTER_SIZE,
    hasPoster: HAS_POSTER,
  },
]

/** Until its picture is kept, a 3D model’s face is the one its maker gave for it, often a photograph of their own. */
const SOURCE_FACES = 'model.'

const faceOf = (row: Row): IndexedItem['faceOf'] => {
  if (row.hasPoster === 1) return 'poster'
  return row.id.startsWith(SOURCE_FACES) ? 'source' : 'asset'
}

const itemId = (source: Source): string => `'${source.name}.' || ${source.rowId}`

/** A source’s finished records in `table` as rows, with their maker and the machine that ran them. */
const read = (source: Source, table: string): string => `
  SELECT ${itemId(source)} AS id, ${source.kind} AS kind, ${source.title} AS title, ${source.prompt} AS prompt,
    ${source.uid} AS uid, nullif(u.name, '') AS makerName, u.email AS makerEmail,
    ${source.project} AS project, ${source.model} AS model,
    (SELECT coalesce(w.claimedBy, w.lastWorkerId) FROM graphicsJobs w WHERE w.id = ${source.runId} LIMIT 1) AS machine,
    ${source.madeAt} AS madeAt, ${source.fileKey} AS fileKey, ${source.fileLatest} AS fileLatest,
    ${source.faceKey} AS faceKey, ${source.faceLatest} AS faceLatest,
    ${source.size?.width ?? 'NULL'} AS width, ${source.size?.height ?? 'NULL'} AS height,
    ${source.hasPoster ?? '0'} AS hasPoster
  FROM ${table} ${source.joins} LEFT JOIN user u ON u.id = ${source.uid}
  WHERE ${source.finished}`

/** The same, of what a caller of `role` may see. */
const readFor = (role: Role, source: Source, table: string): string =>
  role === 'owner'
    ? read(source, table)
    : `${read(source, table)} AND ${OwnersProjects.leftOut(source.project)}`

/** What the Library is asked for: by whom, a kind, a maker, words, and where the page starts. */
export type LibraryQuery = {
  readonly role: Role
  readonly kind: LibraryKind | null
  /** A member's id: only what they made; null for everyone's. */
  readonly maker: string | null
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
          ? { id: row.uid, name: personName({ name: row.makerName ?? '', email: row.makerEmail }) }
          : null,
      project: row.project,
      model: row.model,
      machine: row.machine,
      madeAt: row.madeAt,
      asset: assetOf(file),
      width: row.width,
      height: row.height,
      wantsPoster: takesPoster(row.kind) && row.hasPoster === 0,
    },
    file,
    face: row.faceKey ? { key: row.faceKey, latest: row.faceLatest === 1 } : null,
    faceOf: faceOf(row),
  }
}

/** Newest first, then by id: the order every source is read in, and the order pages are cut in. */
const newestFirst = (a: Row, b: Row): number => {
  if (a.madeAt !== b.madeAt) return a.madeAt < b.madeAt ? 1 : -1
  return a.id < b.id ? 1 : -1
}

export class LibraryIndex {
  private readonly db: Pick<D1Database, 'prepare' | 'batch'>

  constructor(db: Pick<D1Database, 'prepare' | 'batch'>) {
    this.db = db
  }

  /** One page of the team's finished assets, newest first. */
  async page(query: LibraryQuery): Promise<{ items: IndexedItem[]; next: Cursor | null }> {
    const { kind, maker } = query
    const sources = SOURCES.filter(
      (source) =>
        (kind === null || source.kinds.includes(kind)) &&
        (maker === null || source.newestByMaker !== null),
    )
    const answers = await this.db.batch<Row>(sources.map((source) => this.newestOf(source, query)))
    const rows = answers.flatMap((answer) => answer.results).toSorted(newestFirst)
    const items = rows.slice(0, query.limit).map(indexedOf)
    const last = items.at(-1)
    return {
      items,
      next:
        rows.length > query.limit && last ? { madeAt: last.item.madeAt, id: last.item.id } : null,
    }
  }

  /** One finished asset by its id, or null when there is none a caller of `role` may see. */
  async find(id: string, role: Role): Promise<IndexedItem | null> {
    const dot = id.indexOf('.')
    const source = SOURCES.find((each) => each.name === id.slice(0, dot))
    if (!source) return null
    const row = await this.db
      .prepare(`${readFor(role, source, source.table)} AND ${source.rowId} = ?`)
      .bind(id.slice(dot + 1))
      .first<Row>()
    return row ? indexedOf(row) : null
  }

  /** A source’s part of a page, and one more row to tell whether another page follows. */
  private newestOf(source: Source, query: LibraryQuery): D1PreparedStatement {
    const conditions: string[] = []
    const values: unknown[] = []
    if (query.kind && source.kinds.length > 1) {
      conditions.push(`${source.kind} = ?`)
      values.push(query.kind)
    }
    if (query.maker) {
      conditions.push(`${source.uid} = ?`)
      values.push(query.maker)
    }
    const words = query.words.trim().toLowerCase()
    if (words !== '') {
      const said = [source.title, source.prompt, source.project, source.model, 'u.name', 'u.email']
      conditions.push(
        `instr(lower(${said.map((each) => `coalesce(${each}, '')`).join(` || ' ' || `)}), ?) > 0`,
      )
      values.push(words)
    }
    if (query.after) {
      // The first condition alone lets the index start at the cursor; the second settles a shared instant.
      conditions.push(`${source.madeAt} <= ? AND (${source.madeAt} < ? OR ${itemId(source)} < ?)`)
      values.push(query.after.madeAt, query.after.madeAt, query.after.id)
    }
    const where = conditions.map((condition) => ` AND ${condition}`).join('')
    const index = (query.maker && source.newestByMaker) || source.newest
    return this.db
      .prepare(
        `${readFor(query.role, source, `${source.table} INDEXED BY ${index}`)}${where} ORDER BY ${source.madeAt} DESC, ${source.rowId} DESC LIMIT ?`,
      )
      .bind(...values, query.limit + 1)
  }
}
