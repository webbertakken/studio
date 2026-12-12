/**
 * Cache-busting for mutable `latest.*` asset aliases.
 *
 * The `latest.<ext>` alias is a **stable URL with mutable content** (it is re-uploaded whenever a
 * new version lands). Browsers cache it (`latestCacheHeaders`, max-age) and an `<img>` whose `src`
 * string is unchanged never re-fetches — so a recomposited variant can stay visually stale until a
 * hard reload. Appending `?v=<uploadVersion>` makes each version a distinct URL: the browser fetches
 * the new bytes and React re-renders the element, while every version URL stays individually
 * cacheable. The query string never affects the R2 key lookup (the download route reads the path).
 */

/** Append/replace a `?v=<version>` cache-buster on a `latest.*` path. */
export function versionedAssetPath(path: string, version: number): string
export function versionedAssetPath(path: string | null, version: number): string | null
export function versionedAssetPath(path: string | null, version: number): string | null {
  if (!path) return path
  if (!Number.isInteger(version) || version <= 0) return path
  const [base, query = ''] = path.split('?')
  const params = new URLSearchParams(query)
  params.set('v', String(version))
  return `${base}?${params.toString()}`
}
