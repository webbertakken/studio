/**
 * The parts of a query's expansion (docs/specs/015-studio/brainstorming.md, Expanding a query;
 * blueprint A5): its directions, its two lenses of solution pictures, and a direction's ideas.
 * Each part is claimed with one conditional update, so it is written once: a request that loses
 * the claim answers the stored part, or `202` while another request writes it. A failure sets the
 * part `failed` with its code; only Retry asks for it again.
 *
 * A part is on the way to a brainstorm's first answer, so its D1 reads run together wherever they
 * do not depend on each other (spec, Speed): the query with its brainstorm in one read; then the
 * claim, the tree the words are told about, and the words' rate and budget; and a written part is
 * answered from the rows it wrote, never read back.
 */

import { Hono, type Context } from 'hono'
import {
  ANGLES_PER_CALL,
  DIRECTIONS_PER_SET,
  galleryAngleCountOf,
  MAX_QUERIES,
  PART_CLAIM_STALE_MS,
  PICTURES_PER_LENS,
  TAKES_PER_ANGLE,
} from '../../../shared/brainstorm/limits'
import type { WordsContext, WordsRequest } from '../../../shared/brainstorm/prompts'
import { cutAtWord, TITLE_MAX } from '../../../shared/brainstorm/text'
import type { WordsAnswer } from '../../../shared/brainstorm/wordsAnswer'
import { memberOf, bodyFields } from '../../../shared/kernel'
import { telemetry } from '../../../shared/telemetry'
import {
  LENSES,
  type BrainstormIdea,
  type BrainstormPicture,
  type Lens,
  type PartName,
} from '../../../shared/types/brainstorm'
import { deletePictureObjects, pictureModelOf, refuse } from './http'
import { pictureRoomFor, picturesOf, queuePictures } from './pictures'
import type { ClaimMode, QueryTree } from './repository'
import {
  pictureViewOf,
  queryViewOf,
  storedQueryOf,
  writtenPictureRowOf,
  type PictureRow,
  type StoredIdea,
  type StoredPicture,
  type StoredQuery,
} from './rows'
import type { BrainstormApp } from './types'
import { Words, type WordsAdmission, type WordsDependencies, type WordsRefusal } from './words'

type PartContext = Context<BrainstormApp>

const NOT_FOUND = { error: 'not found' } as const

/** What a call is told: the root, the trail to the base query, and the base query. */
const contextOf = (tree: QueryTree, base: string): WordsContext => ({
  root: tree.rootText ?? base,
  trail: tree.trail.length > 1 ? tree.trail.map((step) => step.title) : [],
  query: base,
})

const wordsDependencies = (c: PartContext): WordsDependencies => ({
  model: c.get('wordsModel'),
  mode: c.env.MODE ?? 'production',
  calls: c.get('brainstormRepository').wordCalls,
  now: c.get('now'),
  newId: c.get('newId'),
})

const admit = (c: PartContext, query: StoredQuery) => Words.admit(wordsDependencies(c), query.uid)

const writeWords = (
  c: PartContext,
  query: StoredQuery,
  request: WordsRequest,
  context: WordsContext,
  admission: WordsAdmission,
) => Words.write(wordsDependencies(c), query.uid, request, context, admission)

/**
 * Claim a part. `won` when this request writes it; otherwise the answer to give: the stored part
 * (`stored`), `202` while another request writes it, or `partNotReady` for more or again too early.
 */
const claim = async (
  c: PartContext,
  query: StoredQuery,
  part: PartName,
  mode: ClaimMode,
): Promise<'won' | 'stored' | 'writing' | 'notReady'> => {
  const now = c.get('now')()
  const won = await c
    .get('brainstormRepository')
    .claimPart(
      query,
      part,
      mode,
      now.toISOString(),
      new Date(now.getTime() - PART_CLAIM_STALE_MS).toISOString(),
    )
  if (won) return 'won'
  const current = await c.get('brainstormRepository').getQuery(query.uid, query.id)
  const state = current?.[`${part}State`]
  if (state === 'writing') return 'writing'
  if (mode === 'write' && state === 'done') return 'stored'
  return 'notReady'
}

/** Settle a claimed part after a refusal, and answer it in place. */
const failPart = async (
  c: PartContext,
  query: StoredQuery,
  part: PartName,
  refusal: WordsRefusal,
  restoreDone: boolean,
) => {
  await c
    .get('brainstormRepository')
    .settlePart(query, part, restoreDone ? 'done' : 'failed', refusal.code)
  return refuse(c, refusal.code, refusal.message)
}

/** A brainstorm's own query, with the brainstorm it belongs to, in one read. */
const ownQuery = (c: PartContext) =>
  c.get('brainstormRepository').getOwnedQuery(c.get('uid'), c.req.param('id') ?? '')

const answerDirections = (c: PartContext, directions: ReadonlyArray<StoredQuery>) =>
  c.json({ state: 'done' as const, directions: directions.map(queryViewOf) })

const storedDirections = async (c: PartContext, query: StoredQuery) =>
  answerDirections(c, await c.get('brainstormRepository').directionsOf(query.uid, query.id))

const storedLens = async (c: PartContext, query: StoredQuery, lens: Lens) => {
  const { pictures } = await c.get('brainstormRepository').viewOf(query)
  return c.json({ state: 'done' as const, pictures: pictures.filter((each) => each.slot === lens) })
}

const storedIdeas = async (c: PartContext, query: StoredQuery) =>
  c.json({
    state: 'done' as const,
    ideas: await c
      .get('brainstormRepository')
      .ideas.viewsOf(query.uid, query.brainstormId, [query.id]),
  })

/** A picture just written, as the page shows it: queued now, or never queued; not yet saved. */
const writtenPictureView = (picture: StoredPicture, queued: boolean) =>
  pictureViewOf(writtenPictureRowOf(picture, queued), false)

const directionsOf = (answer: WordsAnswer) =>
  answer.call === 'directions' ? answer.directions : []
const picturesWritten = (answer: WordsAnswer) => (answer.call === 'pictures' ? answer.pictures : [])
const ideasWritten = (answer: WordsAnswer) => (answer.call === 'ideas' ? answer.ideas : [])

export const partRoutes = new Hono<BrainstormApp>()
  // A base query's four directions; `more` writes a further set of four.
  .post('/queries/:id/directions', async (c) => {
    const started = c.get('now')().getTime()
    const owned = await ownQuery(c)
    if (owned === null) return c.json(NOT_FOUND, 404)
    const { query } = owned
    const repository = c.get('brainstormRepository')
    const more = (await bodyFields(c.req)).more === true
    if (!more && query.directionsState === 'done') return storedDirections(c, query)
    const [tree, admission] = await Promise.all([
      repository.treeOf(query, query.id),
      admit(c, query),
    ])
    if (tree.size + DIRECTIONS_PER_SET > MAX_QUERIES) return refuse(c, 'queryLimit')
    const claimed = await claim(c, query, 'directions', more ? 'more' : 'write')
    if (claimed === 'stored') return storedDirections(c, query)
    if (claimed === 'writing') return c.json({ state: 'writing' as const, directions: [] }, 202)
    if (claimed === 'notReady') return refuse(c, 'partNotReady')
    // Under the claim no other request writes these directions, so the sets read now stay true.
    const [written, earlier] = await Promise.all([
      writeWords(c, query, { call: 'directions' }, contextOf(tree, query.text), admission),
      more ? repository.directionsOf(query.uid, query.id) : [],
    ])
    if (!written.ok) return failPart(c, query, 'directions', written.violation, more)
    const setIndex = earlier.reduce((last, each) => Math.max(last, each.setIndex), -1) + 1
    const createdAt = c.get('now')().toISOString()
    const directions = directionsOf(written.value).map((direction, position) => ({
      id: c.get('newId')(),
      brainstormId: query.brainstormId,
      uid: query.uid,
      parentId: query.id,
      kind: direction.kind,
      title: cutAtWord(direction.title, TITLE_MAX),
      text: direction.query,
      setIndex,
      position,
      createdAt,
    }))
    await repository.writeDirections(query, directions)
    telemetry.trace('brainstorm', 'directions written', {
      queryId: query.id,
      setIndex,
      ms: c.get('now')().getTime() - started,
    })
    return answerDirections(c, [...earlier, ...directions.map(storedQueryOf)])
  })

  // A lens's six solution pictures; `again` (Shuffle) writes six new ones.
  .post('/queries/:id/pictures', async (c) => {
    const owned = await ownQuery(c)
    if (owned === null) return c.json(NOT_FOUND, 404)
    const { query, brainstorm } = owned
    const repository = c.get('brainstormRepository')
    const body = await bodyFields(c.req)
    const lens = memberOf(LENSES, body.lens)
    if (lens === null) return refuse(c, 'invalidQuery', 'A lens is wide or deep.')
    const again = body.again === true
    if (!again && query[`${lens}State`] === 'done') return storedLens(c, query, lens)
    const [claimed, modelId, room, tree, admission] = await Promise.all([
      claim(c, query, lens, again ? 'again' : 'write'),
      pictureModelOf(c, brainstorm),
      pictureRoomFor(repository, query.uid, PICTURES_PER_LENS),
      repository.treeOf(query, query.id),
      admit(c, query),
    ])
    if (claimed === 'stored') return storedLens(c, query, lens)
    if (claimed === 'writing') return c.json({ state: 'writing' as const, pictures: [] }, 202)
    if (claimed === 'notReady') return refuse(c, 'partNotReady')
    const unclaim = async (code: 'noPictureModel' | 'pictureLimit') => {
      await repository.settlePart(query, lens, again ? 'done' : 'failed', code)
      return refuse(c, code)
    }
    if (modelId === null) return unclaim('noPictureModel')
    if (!room) return unclaim('pictureLimit')
    const written = await writeWords(
      c,
      query,
      { call: 'pictures', lens },
      contextOf(tree, query.text),
      admission,
    )
    if (!written.ok) return failPart(c, query, lens, written.violation, again)
    if (again)
      deletePictureObjects(c, await repository.pictures.clearLens(query.uid, query.id, lens))
    const pictures = picturesOf(
      {
        brainstormId: query.brainstormId,
        uid: query.uid,
        queryId: query.id,
        slot: lens,
        style: brainstorm.pictureStyle,
        modelId,
        createdAt: c.get('now')().toISOString(),
        newId: c.get('newId'),
      },
      picturesWritten(written.value),
    )
    // A picture's row and its job share the id and need not wait for each other.
    await Promise.all([
      repository.pictures.insertPictures(pictures),
      queuePictures(c, pictures, lens),
    ])
    await repository.settlePart(query, lens, 'done', null)
    return c.json({
      state: 'done' as const,
      pictures: pictures.map((picture) => writtenPictureView(picture, true)),
    })
  })

  // A direction's three ideas, each with its picture.
  .post('/queries/:id/ideas', async (c) => {
    const owned = await ownQuery(c)
    if (owned === null) return c.json(NOT_FOUND, 404)
    const { query, brainstorm } = owned
    const { parentId } = query
    if (query.kind === 'root' || query.kind === 'typed' || parentId === null)
      return refuse(c, 'invalidQuery', 'Ideas belong to directions.')
    const repository = c.get('brainstormRepository')
    if (query.ideasState === 'done') return storedIdeas(c, query)
    const [claimed, tree, admission, modelId] = await Promise.all([
      claim(c, query, 'ideas', 'write'),
      repository.treeOf(query, parentId),
      admit(c, query),
      pictureModelOf(c, brainstorm),
    ])
    if (claimed === 'stored') return storedIdeas(c, query)
    if (claimed !== 'won') return c.json({ state: 'writing' as const, ideas: [] }, 202)
    // The tree is append-only, so a direction's parent is always there; a missing one is a 404.
    if (tree.baseText === null) {
      await repository.settlePart(query, 'ideas', 'failed', null)
      return c.json(NOT_FOUND, 404)
    }
    const written = await writeWords(
      c,
      query,
      { call: 'ideas', direction: `${query.title}: ${query.text}` },
      contextOf(tree, tree.baseText),
      admission,
    )
    if (!written.ok) return failPart(c, query, 'ideas', written.violation, false)
    const ideas = ideasWritten(written.value)
    const createdAt = c.get('now')().toISOString()
    const pictures =
      modelId === null
        ? []
        : picturesOf(
            {
              brainstormId: query.brainstormId,
              uid: query.uid,
              queryId: query.id,
              slot: 'idea',
              style: brainstorm.pictureStyle,
              modelId,
              createdAt,
              newId: c.get('newId'),
            },
            ideas.map((idea) => ({ direction: cutAtWord(idea.title, 40), prompt: idea.picture })),
          )
    const rows = ideas.map((idea, position): StoredIdea => ({
      id: c.get('newId')(),
      brainstormId: query.brainstormId,
      uid: query.uid,
      queryId: query.id,
      position,
      title: cutAtWord(idea.title, TITLE_MAX),
      body: idea.body,
      pictureId: pictures[position]?.id ?? null,
      createdAt,
    }))
    const [, room] = await Promise.all([
      repository.ideas.insertIdeas(rows, pictures),
      pictureRoomFor(repository, query.uid, pictures.length),
    ])
    // Past the limit the ideas are kept and their pictures wait unqueued, with Make picture.
    if (room) await queuePictures(c, pictures, 'idea')
    await repository.settlePart(query, 'ideas', 'done', null)
    const pictureById = new Map(
      pictures.map((picture) => [picture.id, writtenPictureView(picture, room)]),
    )
    return c.json({
      state: 'done' as const,
      ideas: rows.map((idea): BrainstormIdea => ({
        id: idea.id,
        queryId: idea.queryId,
        position: idea.position,
        title: idea.title,
        body: idea.body,
        picture: idea.pictureId === null ? null : (pictureById.get(idea.pictureId) ?? null),
        saved: false,
      })),
    })
  })

/** The Gallery's takes as the page shows them, the stored ones read with their jobs. */
const answerTakes = async (
  c: PartContext,
  query: StoredQuery,
  rows: ReadonlyArray<PictureRow>,
  written: ReadonlyArray<BrainstormPicture> = [],
) => {
  const saved = await c.get('brainstormRepository').saved.savedRefsOf(query.uid, query.brainstormId)
  return c.json({
    state: 'done' as const,
    pictures: [...rows.map((row) => pictureViewOf(row, saved.picture.has(row.id))), ...written],
  })
}

const anglesWritten = (answer: WordsAnswer) => (answer.call === 'angles' ? answer.angles : [])

/**
 * The Gallery's next batch of angles (docs/specs/015-studio/brainstorming.md, Gallery view): asked
 * with the slider's count, it writes `ANGLES_PER_CALL` more angles, two takes each, while fewer are
 * stored, and answers every take. The `grow` claim keeps one writer; another request answers `202`.
 */
export const galleryRoutes = new Hono<BrainstormApp>().post('/queries/:id/angles', async (c) => {
  const started = c.get('now')().getTime()
  const owned = await ownQuery(c)
  if (owned === null) return c.json(NOT_FOUND, 404)
  const { query, brainstorm } = owned
  const repository = c.get('brainstormRepository')
  const angles = galleryAngleCountOf((await bodyFields(c.req)).angles)
  if (angles === null) return refuse(c, 'invalidQuery', 'The Gallery shows 16, 24 or 32 angles.')
  const enough = (rows: ReadonlyArray<PictureRow>) => rows.length >= angles * TAKES_PER_ANGLE
  const stored = await repository.pictures.takeRowsOf(query.uid, query.id)
  if (enough(stored)) return answerTakes(c, query, stored)
  if ((await claim(c, query, 'gallery', 'grow')) !== 'won')
    return c.json({ state: 'writing' as const, pictures: [] }, 202)
  // Under the claim no other request writes takes, so the ones read now stay true.
  const [takes, modelId, room, tree, admission] = await Promise.all([
    repository.pictures.takeRowsOf(query.uid, query.id),
    pictureModelOf(c, brainstorm),
    pictureRoomFor(repository, query.uid, ANGLES_PER_CALL * TAKES_PER_ANGLE),
    repository.treeOf(query, query.id),
    admit(c, query),
  ])
  const settleWith = (code: string | null) =>
    repository.settlePart(query, 'gallery', takes.length > 0 ? 'done' : 'failed', code)
  if (enough(takes)) {
    await repository.settlePart(query, 'gallery', 'done', null)
    return answerTakes(c, query, takes)
  }
  if (modelId === null) {
    await settleWith('noPictureModel')
    return refuse(c, 'noPictureModel')
  }
  const taken = takes.filter((take) => take.position % TAKES_PER_ANGLE === 0)
  const written = await writeWords(
    c,
    query,
    { call: 'angles', taken: taken.map((take) => take.direction) },
    contextOf(tree, query.text),
    admission,
  )
  if (!written.ok) {
    await settleWith(written.violation.code)
    return refuse(c, written.violation.code, written.violation.message)
  }
  const pictures = picturesOf(
    {
      brainstormId: query.brainstormId,
      uid: query.uid,
      queryId: query.id,
      slot: 'gallery',
      style: brainstorm.pictureStyle,
      modelId,
      createdAt: c.get('now')().toISOString(),
      newId: c.get('newId'),
      firstPosition: taken.length * TAKES_PER_ANGLE,
    },
    anglesWritten(written.value).flatMap((angle) =>
      angle.prompts.map((prompt) => ({ direction: angle.name, prompt })),
    ),
  )
  // Past the limit the takes are kept and wait unqueued, with Make picture (spec, Pictures: Limit).
  await Promise.all([
    repository.pictures.insertPictures(pictures),
    room ? queuePictures(c, pictures, 'gallery') : Promise.resolve(),
  ])
  await repository.settlePart(query, 'gallery', 'done', null)
  telemetry.trace('brainstorm', 'angles written', {
    queryId: query.id,
    angles: taken.length + pictures.length / TAKES_PER_ANGLE,
    queued: room,
    ms: c.get('now')().getTime() - started,
  })
  return answerTakes(
    c,
    query,
    takes,
    pictures.map((picture) => writtenPictureView(picture, room)),
  )
})
