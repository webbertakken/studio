import { networkOf } from '../network'

/** The network Cloudflare names as the address of a request that a Worker of another zone passed on. */
const WORKERS_NETWORK = '2a06:98c0:3600:0::/64'

/**
 * Where a request came from, as Cloudflare places its address (team.md, Agents; worker-pool.md, Joining the pool):
 * `Utrecht, NL`, the country alone, or null where it is not known. A request that another Worker passed on is placed
 * where that Worker ran, which says nothing of who asked. The caller has no say in it.
 */
export const requestPlace = (request: Request): string | null => {
  if (networkOf(request) === WORKERS_NETWORK) return null
  const place = request.cf
  const parts = [place?.city, place?.country].filter(
    (part): part is string => typeof part === 'string' && part !== '',
  )
  return parts.length > 0 ? parts.join(', ') : null
}
