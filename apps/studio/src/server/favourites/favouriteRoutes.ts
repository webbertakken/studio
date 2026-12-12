import { Hono } from 'hono'
import { decodedBody } from '../../shared/kernel'
import { studioAuthMiddleware } from '../auth/studioAuthMiddleware'
import type { StudioAuthEnv, StudioAuthContext } from '../auth/types'
import { createStudioDatabase } from '../db/studioClient'
import { bulkFavouriteBody, favouriteBody } from './favouriteBodies'
import { addFavourite, removeFavourite, getUserFavourites, getBulkFavouriteState } from './queries'
/**
 * Hono routes for the asset favourites system.
 * POST /favourites — add a favourite
 * DELETE /favourites — remove a favourite
 * GET /favourites — get current user's favourites
 * POST /favourites/bulk — get favourite state + counts for multiple paths
 */

export const favouriteRoutes = new Hono<
  { Bindings: StudioAuthEnv & { STUDIO_DB: D1Database } } & StudioAuthContext
>()
  .use('/*', studioAuthMiddleware)

  .post('/favourites', async (c) => {
    const decoded = await decodedBody(c.req, favouriteBody)
    if (!decoded.ok) return c.json({ error: decoded.reason }, 400)
    const { assetPath } = decoded.value
    if (!assetPath) {
      return c.json({ error: 'Missing required field: assetPath' }, 400)
    }

    const uid = c.get('uid')
    const database = createStudioDatabase(c.env.STUDIO_DB)
    await addFavourite(database, uid, assetPath)
    return c.json({ favourited: true, assetPath }, 201)
  })

  .delete('/favourites', async (c) => {
    const decoded = await decodedBody(c.req, favouriteBody)
    if (!decoded.ok) return c.json({ error: decoded.reason }, 400)
    const { assetPath } = decoded.value
    if (!assetPath) {
      return c.json({ error: 'Missing required field: assetPath' }, 400)
    }

    const uid = c.get('uid')
    const database = createStudioDatabase(c.env.STUDIO_DB)
    await removeFavourite(database, uid, assetPath)
    return c.json({ favourited: false, assetPath })
  })

  .get('/favourites', async (c) => {
    const uid = c.get('uid')
    const database = createStudioDatabase(c.env.STUDIO_DB)
    const paths = await getUserFavourites(database, uid)
    return c.json({ favourites: paths })
  })

  .post('/favourites/bulk', async (c) => {
    const decoded = await decodedBody(c.req, bulkFavouriteBody)
    if (!decoded.ok) return c.json({ error: decoded.reason }, 400)
    const { assetPaths } = decoded.value

    const uid = c.get('uid')
    const database = createStudioDatabase(c.env.STUDIO_DB)
    const state = await getBulkFavouriteState(database, uid, assetPaths)
    return c.json(state)
  })
