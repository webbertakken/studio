// How many sign-in links one e-mail is mailed (architecture.md, Sign-in link by e-mail). The mail is written down in
// the statement that counts the earlier ones, so links asked for at once, or from several places, never pass the most.
import { and, count, eq, gt, sql } from 'drizzle-orm'
import { DAY_MS, MINUTE_MS } from '../../shared/kernel'
import type { Database } from '../db/database'
import { signInLinkMail } from './schema'

/** Links to one e-mail in any 60 seconds. */
export const LINKS_PER_MINUTE = 3

/** Links to one e-mail in any 24 hours: room for a clumsy day, and no more mail than a person shrugs at. */
export const LINKS_PER_DAY = 10

/** `allowed`, or the allowance that is used up. */
export type LinkDecision = 'allowed' | 'minute' | 'day'

const take = async (db: Database, email: string, now: Date): Promise<LinkDecision> => {
  const dayAgo = now.getTime() - DAY_MS
  const minuteAgo = now.getTime() - MINUTE_MS
  const taken = await db.run(sql`
    INSERT INTO signInLinkMail (id, email, askedAt)
    SELECT ${crypto.randomUUID()}, ${email}, ${now.getTime()}
    WHERE (SELECT COUNT(*) FROM signInLinkMail WHERE email = ${email} AND askedAt > ${dayAgo}) < ${LINKS_PER_DAY}
      AND (SELECT COUNT(*) FROM signInLinkMail WHERE email = ${email} AND askedAt > ${minuteAgo}) < ${LINKS_PER_MINUTE}
  `)
  if (taken.meta.changes === 1) return 'allowed'
  const today = await db
    .select({ links: count() })
    .from(signInLinkMail)
    .where(and(eq(signInLinkMail.email, email), gt(signInLinkMail.askedAt, new Date(dayAgo))))
    .get()
  return (today?.links ?? 0) >= LINKS_PER_DAY ? 'day' : 'minute'
}

export const LinkAllowance = { take } as const
