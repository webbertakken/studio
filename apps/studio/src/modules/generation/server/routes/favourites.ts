import { Hono } from 'hono'
import { createStudioDatabase } from '../../../../server/db/studioClient'
import {
  addFavourite,
  bulkFavouriteBody,
  favouriteBody,
  removeFavourite,
  getUserFavourites,
  getBulkFavouriteState,
} from '../../../../server/favourites'
/**
 * Favourite routes.
 * POST /api/favourites — add a favourite
 * DELETE /api/favourites — remove a favourite
 * GET /api/favourites — get current user's favourites
 * POST /api/favourites/bulk — get favourite state for multiple asset paths
 */
import { decodedBody } from '../../../../shared/kernel'
import type { GraphicsApp } from '../types'

export const favouriteRoutes = new Hono<GraphicsApp>()

  .post('/favourites', async (c) => {
    const decoded = await decodedBody(c.req, favouriteBody)
    if (!decoded.ok) return c.json({ error: decoded.reason }, 400)
    const { assetPath } = decoded.value
    if (!assetPath) return c.json({ error: 'Missing assetPath' }, 400)

    const uid = c.get('uid')
    await addFavourite(createStudioDatabase(c.env.STUDIO_DB), uid, assetPath)
    return c.json({ status: 'added' })
  })

  .delete('/favourites', async (c) => {
    const decoded = await decodedBody(c.req, favouriteBody)
    if (!decoded.ok) return c.json({ error: decoded.reason }, 400)
    const { assetPath } = decoded.value
    if (!assetPath) return c.json({ error: 'Missing assetPath' }, 400)

    const uid = c.get('uid')
    await removeFavourite(createStudioDatabase(c.env.STUDIO_DB), uid, assetPath)
    return c.json({ status: 'removed' })
  })

  .get('/favourites', async (c) => {
    const uid = c.get('uid')
    const favourites = await getUserFavourites(createStudioDatabase(c.env.STUDIO_DB), uid)
    return c.json(favourites)
  })

  .post('/favourites/bulk', async (c) => {
    const decoded = await decodedBody(c.req, bulkFavouriteBody)
    if (!decoded.ok) return c.json({ error: decoded.reason }, 400)
    const { assetPaths } = decoded.value

    const uid = c.get('uid')
    const state = await getBulkFavouriteState(
      createStudioDatabase(c.env.STUDIO_DB),
      uid,
      assetPaths,
    )
    return c.json(state)
  })
