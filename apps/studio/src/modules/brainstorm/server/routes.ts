/**
 * Brainstorming's routes (docs/specs/015-studio/brainstorming.md; blueprint A4), behind the
 * studio's auth: every operator with a studio role may use them, and each reads and writes the
 * caller's own rows only, so another operator's id answers 404.
 */

import { Hono } from 'hono'
import {
  DAILY_NEURON_BUDGET,
  DEFAULT_GALLERY_ANGLES,
  DEFAULT_PICTURE_MODEL,
  galleryAngleCountOf,
  MAX_BRAINSTORMS,
  MAX_QUERIES,
} from '../../../shared/brainstorm/limits'
import { cutAtWord, queryTextOf, TITLE_MAX } from '../../../shared/brainstorm/text'
import { CalendarDate, type PlayerUid, memberOf, bodyFields } from '../../../shared/kernel'
import { telemetry } from '../../../shared/telemetry'
import { BRAINSTORM_VIEWS, SAVED_KINDS } from '../../../shared/types/brainstorm'
import {
  deletePictureObjects,
  pictureModelIdOf,
  pictureStyleOf,
  refuse,
  type BrainstormContext,
} from './http'
import type { StoredBrainstorm } from './rows'
import type { BrainstormApp } from './types'

const NOT_FOUND = { error: 'not found' } as const

const ownBrainstorm = (c: BrainstormContext, id: string) =>
  c.get('brainstormRepository').getBrainstorm(c.get('uid'), id)

const answerDetail = async (c: BrainstormContext, brainstorm: StoredBrainstorm, status?: 201) => {
  const detail = await c.get('brainstormRepository').detailOf(brainstorm)
  return status === undefined ? c.json({ brainstorm: detail }) : c.json({ brainstorm: detail }, 201)
}

const newQuery = (
  c: BrainstormContext,
  input: {
    readonly brainstormId: string
    readonly parentId: string | null
    readonly kind: 'root' | 'typed'
    readonly text: string
    readonly position: number
    readonly uid: PlayerUid
  },
) => ({
  id: c.get('newId')(),
  brainstormId: input.brainstormId,
  uid: input.uid,
  parentId: input.parentId,
  kind: input.kind,
  title: cutAtWord(input.text, TITLE_MAX),
  text: input.text,
  setIndex: 0,
  position: input.position,
  createdAt: c.get('now')().toISOString(),
})

export const brainstormRoutes = new Hono<BrainstormApp>()
  .get('/brainstorms', async (c) =>
    c.json({ brainstorms: await c.get('brainstormRepository').listBrainstorms(c.get('uid')) }),
  )

  .post('/brainstorms', async (c) => {
    const repository = c.get('brainstormRepository')
    const uid = c.get('uid')
    const body = await bodyFields(c.req)
    const text = queryTextOf(body.query)
    if (text === null) return refuse(c, 'invalidQuery')
    const pictureStyle =
      body.pictureStyle === undefined ? 'illustration' : pictureStyleOf(body.pictureStyle)
    if (pictureStyle === null) return refuse(c, 'invalidQuery', 'That picture style is unknown.')
    const pictureModelId = await pictureModelIdOf(c, body.pictureModelId)
    if (pictureModelId === false)
      return refuse(c, 'invalidQuery', 'That picture model is not offered.')
    if ((await repository.countBrainstorms(uid)) >= MAX_BRAINSTORMS)
      return refuse(c, 'brainstormLimit')
    const id = c.get('newId')()
    const root = newQuery(c, {
      brainstormId: id,
      parentId: null,
      kind: 'root',
      text,
      position: 0,
      uid,
    })
    const brainstorm: StoredBrainstorm = {
      id,
      uid,
      title: root.title,
      rootQueryId: root.id,
      focusQueryId: root.id,
      pictureStyle,
      pictureModelId: pictureModelId ?? null,
      galleryAngles: DEFAULT_GALLERY_ANGLES,
      createdAt: root.createdAt,
      updatedAt: root.createdAt,
    }
    await repository.createBrainstorm(brainstorm, root)
    telemetry.trace('brainstorm', 'brainstorm started', { brainstormId: id })
    return answerDetail(c, brainstorm, 201)
  })

  .get('/brainstorms/:id', async (c) => {
    const brainstorm = await ownBrainstorm(c, c.req.param('id'))
    return brainstorm === null ? c.json(NOT_FOUND, 404) : answerDetail(c, brainstorm)
  })

  .patch('/brainstorms/:id', async (c) => {
    const brainstorm = await ownBrainstorm(c, c.req.param('id'))
    if (brainstorm === null) return c.json(NOT_FOUND, 404)
    const body = await bodyFields(c.req)
    const pictureStyle =
      body.pictureStyle === undefined ? undefined : pictureStyleOf(body.pictureStyle)
    if (pictureStyle === null) return refuse(c, 'invalidQuery', 'That picture style is unknown.')
    const pictureModelId = await pictureModelIdOf(c, body.pictureModelId)
    const galleryAngles =
      body.galleryAngles === undefined ? undefined : galleryAngleCountOf(body.galleryAngles)
    if (galleryAngles === null)
      return refuse(c, 'invalidQuery', 'The Gallery shows 16, 24 or 32 angles.')
    if (pictureModelId === false)
      return refuse(c, 'invalidQuery', 'That picture model is not offered.')
    const change = {
      ...(pictureStyle === undefined ? {} : { pictureStyle }),
      ...(pictureModelId === undefined ? {} : { pictureModelId }),
      ...(galleryAngles === undefined ? {} : { galleryAngles }),
    }
    const repository = c.get('brainstormRepository')
    await repository.updateBrainstorm(
      c.get('uid'),
      brainstorm.id,
      change,
      c.get('now')().toISOString(),
    )
    return answerDetail(c, { ...brainstorm, ...change })
  })

  .delete('/brainstorms/:id', async (c) => {
    const brainstorm = await ownBrainstorm(c, c.req.param('id'))
    if (brainstorm === null) return c.json(NOT_FOUND, 404)
    const pictureIds = await c
      .get('brainstormRepository')
      .deleteBrainstorm(c.get('uid'), brainstorm.id)
    deletePictureObjects(c, pictureIds)
    telemetry.trace('brainstorm', 'brainstorm deleted', {
      brainstormId: brainstorm.id,
      pictures: pictureIds.length,
    })
    return c.json({ ok: true as const })
  })

  // Make a query the base query; the operator's queued pictures of other queries are set aside,
  // so the workers serve what is on screen. The base query's own pictures and its directions'
  // idea pictures stay queued.
  .post('/brainstorms/:id/focus', async (c) => {
    const repository = c.get('brainstormRepository')
    const uid = c.get('uid')
    const body = await bodyFields(c.req)
    const [brainstorm, query] = await Promise.all([
      ownBrainstorm(c, c.req.param('id')),
      typeof body.queryId === 'string' ? repository.getQuery(uid, body.queryId) : null,
    ])
    if (brainstorm === null || query === null || query.brainstormId !== brainstorm.id)
      return c.json(NOT_FOUND, 404)
    const superseded = await repository.focus(brainstorm, query.id, c.get('now')().toISOString())
    if (superseded > 0) telemetry.trace('brainstorm', 'pictures superseded', { count: superseded })
    return c.json({ superseded })
  })

  // A query the operator wrote, under a query of the brainstorm.
  .post('/brainstorms/:id/queries', async (c) => {
    const repository = c.get('brainstormRepository')
    const uid = c.get('uid')
    const brainstorm = await ownBrainstorm(c, c.req.param('id'))
    if (brainstorm === null) return c.json(NOT_FOUND, 404)
    const body = await bodyFields(c.req)
    const text = queryTextOf(body.text)
    if (text === null) return refuse(c, 'invalidQuery')
    const parent =
      typeof body.parentId === 'string' ? await repository.getQuery(uid, body.parentId) : null
    if (parent === null || parent.brainstormId !== brainstorm.id) return c.json(NOT_FOUND, 404)
    if ((await repository.countQueries(uid, brainstorm.id)) >= MAX_QUERIES)
      return refuse(c, 'queryLimit')
    const siblings = await repository.childrenOf(uid, parent.id)
    const query = newQuery(c, {
      brainstormId: brainstorm.id,
      parentId: parent.id,
      kind: 'typed',
      text,
      position: siblings.filter((sibling) => sibling.kind === 'typed').length,
      uid,
    })
    await repository.insertQueries([query])
    const stored = await repository.getQuery(uid, query.id)
    if (stored === null) return c.json(NOT_FOUND, 404)
    const { query: view } = await repository.viewOf(stored)
    return c.json({ query: view }, 201)
  })

  .get('/queries/:id', async (c) => {
    const repository = c.get('brainstormRepository')
    const query = await repository.getQuery(c.get('uid'), c.req.param('id'))
    return query === null
      ? c.json(NOT_FOUND, 404)
      : c.json({ view: await repository.viewOf(query) })
  })

  // Read together with the query: the statuses filter on the caller's uid, so another's are none.
  .get('/queries/:id/pictures', async (c) => {
    const repository = c.get('brainstormRepository')
    const uid = c.get('uid')
    const id = c.req.param('id')
    const [query, pictures] = await Promise.all([
      repository.getQuery(uid, id),
      repository.pictureStatuses({ uid, id }),
    ])
    return query === null ? c.json(NOT_FOUND, 404) : c.json({ pictures })
  })

  .post('/brainstorms/:id/pins', async (c) => {
    const repository = c.get('brainstormRepository')
    const uid = c.get('uid')
    const brainstorm = await ownBrainstorm(c, c.req.param('id'))
    if (brainstorm === null) return c.json(NOT_FOUND, 404)
    const body = await bodyFields(c.req)
    const view = memberOf(BRAINSTORM_VIEWS, body.view)
    if (view === null) return refuse(c, 'invalidQuery', 'A view is map, list or gallery.')
    const query =
      typeof body.queryId === 'string' ? await repository.getQuery(uid, body.queryId) : null
    if (query === null || query.brainstormId !== brainstorm.id) return c.json(NOT_FOUND, 404)
    const id = await repository.pins.pin({
      id: c.get('newId')(),
      brainstormId: brainstorm.id,
      uid,
      queryId: query.id,
      view,
      createdAt: c.get('now')().toISOString(),
    })
    const pin = (await repository.pins.pinsOf(uid, brainstorm.id)).find((each) => each.id === id)
    return pin === undefined ? c.json(NOT_FOUND, 404) : c.json({ pin })
  })

  .delete('/pins/:id', async (c) =>
    (await c.get('brainstormRepository').pins.deletePin(c.get('uid'), c.req.param('id')))
      ? c.json({ ok: true as const })
      : c.json(NOT_FOUND, 404),
  )

  .post('/brainstorms/:id/saved', async (c) => {
    const repository = c.get('brainstormRepository')
    const uid = c.get('uid')
    const brainstorm = await ownBrainstorm(c, c.req.param('id'))
    if (brainstorm === null) return c.json(NOT_FOUND, 404)
    const body = await bodyFields(c.req)
    const kind = memberOf(SAVED_KINDS, body.kind)
    if (kind === null) return refuse(c, 'invalidQuery', 'A saved resource is a picture or an idea.')
    const refId = typeof body.refId === 'string' ? body.refId : ''
    const target =
      kind === 'picture'
        ? await repository.pictures.getPicture(uid, refId)
        : await repository.ideas.getIdea(uid, refId)
    if (target === null || target.brainstormId !== brainstorm.id) return c.json(NOT_FOUND, 404)
    const saved = await repository.saved.save({
      id: c.get('newId')(),
      brainstormId: brainstorm.id,
      uid,
      kind,
      refId,
      createdAt: c.get('now')().toISOString(),
    })
    return saved === null ? c.json(NOT_FOUND, 404) : c.json({ saved })
  })

  .delete('/saved/:id', async (c) =>
    (await c.get('brainstormRepository').saved.unsave(c.get('uid'), c.req.param('id')))
      ? c.json({ ok: true as const })
      : c.json(NOT_FOUND, 404),
  )

  .get('/models', async (c) => {
    const models = await c.get('brainstormRepository').pictures.pictureModels()
    const defaultModelId =
      (models.find((model) => model.id === DEFAULT_PICTURE_MODEL) ?? models[0])?.id ?? null
    return c.json({ models, defaultModelId })
  })

  .get('/words/budget', async (c) => {
    const day = CalendarDate.fromEpochMs(c.get('now')().getTime())
    const spentNeurons = await c.get('brainstormRepository').wordCalls.spentNeurons(day)
    return c.json({ day, spentNeurons, budgetNeurons: DAILY_NEURON_BUDGET })
  })
