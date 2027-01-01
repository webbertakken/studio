import type { Context } from 'hono'
import type { StudioAccess } from './studioAccess'

/**
 * Keeps a browser signed in for as long as its person comes back: a session renewed in the database needs its cookie
 * renewed as well, or the browser drops it a week after the sign-in. Call it once the answer is there.
 */
export const handRenewedCookies = (context: Pick<Context, 'header'>, access: StudioAccess) => {
  if (!access.ok) return
  for (const cookie of access.renewedCookies ?? []) {
    context.header('set-cookie', cookie, { append: true })
  }
}
