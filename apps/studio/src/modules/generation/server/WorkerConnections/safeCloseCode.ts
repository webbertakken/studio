/**
 * RFC 6455 §7.4.2 forbids certain pseudo-codes (1005/1006/1015) and the
 * non-private range 1002-1014 inside a close frame.  Cloudflare hands
 * those to us when a peer crashes; the DO must coerce them to `1000`
 * before echoing back, or the client sees a misleading 1006.
 */
export function safeCloseCode(code: number): number {
  if (code >= 3000) return code
  if (code === 1000 || code === 1001 || code === 1011) return code
  return 1000
}
