// The sign-in link by e-mail (architecture.md, Sign-in link by e-mail): mailed only to an e-mail admission would
// let in, through Cloudflare Email Service; anyone else gets the same answer and no mail.
import { normaliseEmail } from '../../modules/team/server/admission'
import { judgeAdmission } from '../../modules/team/server/team'
import { telemetry } from '../../shared/telemetry'
import type { Database } from '../db/database'
import type { StudioEnv } from '../env'

/** The address sign-in links come from: the studio's sending subdomain. */
export const SIGN_IN_SENDER = 'sign-in@studio.takken.io'

/** How long a sign-in link works. */
export const SIGN_IN_LINK_LIFETIME_S = 10 * 60

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null

const codeOf = (error: unknown): string =>
  isRecord(error) && typeof error['code'] === 'string' ? error['code'] : 'E_UNKNOWN'

const escapeHtml = (text: string): string =>
  text
    .replaceAll('&', '&amp;')
    .replaceAll('"', '&quot;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')

/** The mail: one sentence, the link, and what to do if it was not asked for. */
export const signInMail = (url: string) => ({
  subject: 'Your link to sign in to the studio',
  text: [
    'Open this link to sign in to the studio. It works once, for 10 minutes.',
    '',
    url,
    '',
    'If you did not ask to sign in, ignore this mail; nothing happens without the link.',
  ].join('\n'),
  html: `<p>Open this link to sign in to the studio. It works once, for 10 minutes.</p><p><a href="${escapeHtml(url)}">Sign in to the studio</a></p><p>If you did not ask to sign in, ignore this mail; nothing happens without the link.</p>`,
})

/**
 * Mails the link when admission would let the e-mail in and its limit allows; otherwise sends nothing. Never throws:
 * the answer to the asker is the same either way.
 */
export const sendSignInLink = async (
  env: Pick<StudioEnv, 'SIGN_IN_EMAIL' | 'SIGN_IN_RATE_LIMIT' | 'STUDIO_OWNER_EMAIL'>,
  db: Database,
  input: { readonly email: string; readonly url: string },
  now: Date,
): Promise<void> => {
  const email = normaliseEmail(input.email)
  const binding = env.SIGN_IN_EMAIL
  if (!binding) return
  const admission = await judgeAdmission(
    db,
    { email, emailVerified: true },
    env.STUDIO_OWNER_EMAIL,
    now,
  )
  if (admission.kind === 'refused') {
    telemetry.trace('signInLink', 'no link sent: admission would refuse', {
      domain: email.split('@')[1],
    })
    return
  }
  const allowed = env.SIGN_IN_RATE_LIMIT
    ? (await env.SIGN_IN_RATE_LIMIT.limit({ key: `sign-in-link:${email}` })).success
    : true
  if (!allowed) {
    telemetry.trace('signInLink', 'no link sent: limit reached for the e-mail', {
      domain: email.split('@')[1],
    })
    return
  }
  try {
    const mail = signInMail(input.url)
    const sent = await binding.send({ from: SIGN_IN_SENDER, to: email, ...mail })
    telemetry.trace('signInLink', 'sign-in link sent', { messageId: sent.messageId })
  } catch (error) {
    telemetry.degraded('signInLink', 'Email Service refused a sign-in link', {
      code: codeOf(error),
    })
  }
}
