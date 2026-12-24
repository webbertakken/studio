/**
 * Cache-Control header builders for R2 asset delivery.
 * Versioned assets are immutable (unique URL per version).
 * Latest alias uses a short cache with ETag for conditional requests.
 */

/** Immutable 1-year cache for versioned assets (e.g. /v3.webp) */
export const versionedCacheHeaders = (): Record<string, string> => ({
  'Cache-Control': 'public, max-age=31536000, immutable',
})

/** 5-minute cache with ETag support for the latest alias (e.g. /latest.webp) */
export const latestCacheHeaders = (etag: string): Record<string, string> => ({
  'Cache-Control': 'public, max-age=300',
  ETag: etag,
})

/** A year in its owner's browser alone, for a file that never changes under its address. */
export const ownerCacheHeaders = (): Record<string, string> => ({
  'Cache-Control': 'private, max-age=31536000, immutable',
})
