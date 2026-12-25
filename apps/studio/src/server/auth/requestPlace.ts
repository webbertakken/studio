/**
 * Where a request came from, as Cloudflare places its address (team.md, Agents): `Utrecht, NL`, the country alone, or
 * null where it is not known. The caller has no say in it, and the address itself is never kept.
 */
export const requestPlace = (request: Request): string | null => {
  const place = request.cf
  const parts = [place?.city, place?.country].filter(
    (part): part is string => typeof part === 'string' && part !== '',
  )
  return parts.length > 0 ? parts.join(', ') : null
}
