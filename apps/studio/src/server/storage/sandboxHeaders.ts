/**
 * Made files answered from the studio's own origin (playground.md, "SVG"): a drawing is a document that can carry a
 * script, so what is opened by itself runs nothing, asks for nothing and is never sniffed as another type.
 */
export const SANDBOX_HEADERS = {
  'Content-Security-Policy': "default-src 'none'; style-src 'unsafe-inline'; sandbox",
  'X-Content-Type-Options': 'nosniff',
} as const

/** Drawings are stored as opaque bytes, so only a route that sandboxes them names them as SVG. */
export const SVG_CONTENT_TYPE = 'image/svg+xml; charset=utf-8'
