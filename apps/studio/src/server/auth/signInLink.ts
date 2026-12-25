// The mail with a sign-in link (architecture.md, Sign-in link by e-mail), sent through Cloudflare Email Service. Who
// gets one, and how many, is decided before the link exists (authDoor.ts).
import { telemetry } from '../../shared/telemetry'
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

/** Mails the link. Never throws: a refusal by Email Service is logged with its code. */
export const mailSignInLink = async (
  env: Pick<StudioEnv, 'SIGN_IN_EMAIL'>,
  { email, url }: { readonly email: string; readonly url: string },
): Promise<void> => {
  if (!env.SIGN_IN_EMAIL) return
  try {
    const mail = signInMail(url)
    const sent = await env.SIGN_IN_EMAIL.send({ from: SIGN_IN_SENDER, to: email, ...mail })
    telemetry.trace('signInLink', 'sign-in link sent', { messageId: sent.messageId })
  } catch (error) {
    telemetry.degraded('signInLink', 'Email Service refused a sign-in link', {
      code: codeOf(error),
    })
  }
}
