/**
 * What a page tells of itself in a report never holds a key, a token, or what somebody typed in another place
 * (docs/specs/012-reports/reports.md, What never goes along).
 */

const CUT = '…'

const SECRETS: readonly (readonly [RegExp, string])[] = [
  [/\bBearer\s+[^\s"',]+/gi, `Bearer ${CUT}`],
  // Keys and tokens of the studio and of others: a short name, a line, and a long rest.
  [/\b(?:s[a-z]k|ms[a-z]|sk|pk|gh[a-z]|whsec|rx[a-z]?)[_-][\w-]{12,}/g, CUT],
  [/\beyJ[\w-]+\.[\w-]+(?:\.[\w-]+)?/g, CUT],
  [/\b(token|key|secret|password|code|signature)=[^&\s"']+/gi, `$1=${CUT}`],
  [/[^\s@"'<>]+@[^\s@"'<>]+\.[^\s@"'<>]+/g, `${CUT}@${CUT}`],
]

export const withoutSecrets = (text: string): string =>
  SECRETS.reduce((left, [secret, instead]) => left.replaceAll(secret, instead), text)

/** What an address may say of itself: the names of what stands open, and nothing that somebody typed. */
const TOLD = new Set(
  'for game item judge kind line mode moment page pages queue resolved round state stop tab v view'.split(
    ' ',
  ),
)

/** The part after these is a token. */
const BEFORE_A_TOKEN = new Set(['invite', 'by-token'])

/** An address of the studio as a report may tell it: every other part of its search is there by name alone. */
export const tellableAddress = (address: string, origin: string): string => {
  const url = new URL(address, origin)
  const parts = url.pathname.split('/')
  const path = parts.map((part, at) => (BEFORE_A_TOKEN.has(parts[at - 1] ?? '') ? CUT : part))
  const search = [...url.searchParams].map(([name, value]) =>
    TOLD.has(name) ? `${name}=${value}` : `${name}=${CUT}`,
  )
  const from = url.origin === origin ? '' : url.origin
  return withoutSecrets(
    `${from}${path.join('/')}${search.length > 0 ? `?${search.join('&')}` : ''}`,
  )
}
