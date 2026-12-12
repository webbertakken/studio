import { telemetry } from '../kernel'
import type { Context } from 'hono'
import { createMiddleware } from 'hono/factory'
import { canAuthorStudioGame } from '../games/index'
import type { StudioAuthContext } from './types'

type StudioAuthEnvironment = { Variables: StudioAuthContext['Variables'] }

/**
 * Answer `403` when the caller may not author `gameId` (admins may author every game, creators only
 * the games they hold a creator role on). Returns `undefined` when access is granted.
 */
export function forbidUnlessGameAccess<E extends StudioAuthEnvironment>(
  c: Context<E>,
  gameId: string,
): Response | undefined {
  if (canAuthorStudioGame(c.get('permissions'), gameId)) return undefined
  telemetry.trace('studioAccess', 'Game access denied', {
    uid: c.get('uid'),
    gameId,
    method: c.req.method,
    path: c.req.path,
  })
  return c.json({ error: 'No creator role on this game', gameId }, 403)
}

/** A row a route read for one game: the row, or the answer to send instead. */
export type AuthorableRow<R> =
  | { readonly row: R; readonly refusal?: undefined }
  | { readonly refusal: Response }

/**
 * The row a route read by id, when there is one and the caller may author its game: `404` with
 * `missing` when there is none, else `403` as `forbidUnlessGameAccess` answers it.
 */
export function authorableRow<E extends StudioAuthEnvironment, R extends { readonly game: string }>(
  c: Context<E>,
  row: R | null | undefined,
  missing: string,
): AuthorableRow<R> {
  if (!row) return { refusal: c.json({ error: missing }, 404) }
  const refusal = forbidUnlessGameAccess(c, row.game)
  return refusal ? { refusal } : { row }
}

/** Route middleware: resolve the request's game id and require access to it. */
export const requireGameAccess = (resolveGameId: (c: Context<StudioAuthEnvironment>) => string) =>
  createMiddleware<StudioAuthEnvironment>(async (c, next) => {
    const denied = forbidUnlessGameAccess(c, resolveGameId(c))
    if (denied) return denied
    await next()
    return undefined
  })
