/**
 * The studio's CORS origin allowlist, matching the platform's (AGENTS.md "CORS allowed origins"):
 * loopback for development, minis.gg and its subdomains, and our own Workers previews only, never
 * the whole workers.dev space. Any other origin is answered with `https://minis.gg`, which a
 * browser then refuses.
 */
export function studioCorsOrigin(origin: string): string {
  if (/^https?:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/.test(origin)) return origin
  if (/^https?:\/\/([^/]+\.)?minis\.gg(:\d+)?$/.test(origin)) return origin
  if (/^https:\/\/[\w-]+\.webber\.workers\.dev$/.test(origin)) return origin
  return 'https://minis.gg'
}
