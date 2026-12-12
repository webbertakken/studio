// The operator's way in (architecture.md, Sign-in link by e-mail): for whoever holds the account's Cloudflare
// credentials and cannot read the e-mail's inbox, a sign-in link written straight into the studio's D1, as the
// studio would have mailed it. Opening it goes through admission like any sign-in, so an e-mail admission would
// refuse gets nothing, and the admission lands in the team's audit log.
//
// Usage: CLOUDFLARE_API_TOKEN=... node scripts/operator-sign-in.ts <e-mail> <file>
// Writes the link to <file> (mode 600), never to the terminal: it signs in whoever opens it, once, for 10 minutes.
import { createHash, randomBytes, randomUUID } from 'node:crypto'
import { writeFileSync } from 'node:fs'

const ACCOUNT = '56af47fda5f6c4707d5779c5b1da06f2'
const STUDIO_DB = 'd513ca5a-e4da-4bfd-a109-016294bac307'
const STUDIO_ORIGIN = 'https://studio.takken.io'
const LIFETIME_MS = 10 * 60 * 1000

const [email, file] = process.argv.slice(2)
const token = process.env.CLOUDFLARE_API_TOKEN
if (!email || !file) throw new Error('Usage: node scripts/operator-sign-in.ts <e-mail> <file>')
if (!token) throw new Error('CLOUDFLARE_API_TOKEN is not set')

// As better-auth's magic link stores a token it was told to hash: SHA-256, base64url without padding.
const linkToken = randomBytes(24).toString('base64url')
const stored = createHash('sha256').update(linkToken).digest('base64url')
const now = Date.now()

const response = await fetch(
  `https://api.cloudflare.com/client/v4/accounts/${ACCOUNT}/d1/database/${STUDIO_DB}/query`,
  {
    method: 'POST',
    headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({
      sql: 'INSERT INTO verification (id, identifier, value, expiresAt, createdAt, updatedAt) VALUES (?, ?, ?, ?, ?, ?)',
      params: [
        randomUUID(),
        `magic-link:${stored}`,
        JSON.stringify({ type: 'magic-link', email: email.trim().toLowerCase() }),
        now + LIFETIME_MS,
        now,
        now,
      ],
    }),
  },
)
const body = await response.json<{ success: boolean; errors: unknown[] }>()
if (!response.ok || !body.success)
  throw new Error(`Writing the link failed: ${JSON.stringify(body.errors)}`)

const query = new URLSearchParams({ token: linkToken, callbackURL: '/' })
writeFileSync(file, `${STUDIO_ORIGIN}/api/auth/magic-link/verify?${query.toString()}\n`, {
  mode: 0o600,
})
process.stdout.write(`A sign-in link for ${email} is in ${file}; it works once, for 10 minutes.\n`)
