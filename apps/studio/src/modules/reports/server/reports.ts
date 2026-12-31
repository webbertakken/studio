/** The reports of one member (docs/specs/012-reports/reports.md): those on their way, and what Reflex says of the rest. */
import { count, desc, eq, sql } from 'drizzle-orm'
import { user } from '../../../server/auth/schema'
import type { Caller } from '../../../server/caller'
import type { Database } from '../../../server/db/database'
import { refuse } from '../../../server/errors'
import { bytesFromBase64, PictureFormat } from '../../../shared/kernel'
import { RELEASE } from '../../../shared/release'
import type { NewReport, SeenReport, SeenReports } from '../../../shared/reports/reportsApi'
import { personName } from '../../../shared/team'
import { telemetry } from '../../../shared/telemetry'
import { Handover } from './handover'
import type { Reflex } from './reflex'
import { reportReader, sentReport } from './schema'

/** How many of one member may wait here at once: each can hold a picture of 1 MB. */
const MOST_WAITING = 40

const NO_POINTS = { all: 0, bug: 0, idea: 0 } as const

/** The picture as Reflex takes it: told by its first bytes, whatever it is called. */
const checkPicture = ({ picture }: NewReport): void => {
  if (picture === null) return
  const bytes = bytesFromBase64(picture.data.slice(picture.data.indexOf(',') + 1))
  if (bytes === null || PictureFormat.sniff(bytes) === null)
    refuse(400, 'bad_request', 'That picture is no PNG, JPEG or WebP')
}

const namesOf = async (db: Database, userId: string): Promise<string> => {
  const row = await db
    .select({ name: user.name, email: user.email })
    .from(user)
    .where(eq(user.id, userId))
    .get()
  return row ? personName(row).slice(0, 100) : 'A member'
}

export const Reports = {
  /** Writes a report down, by the member who sends it, and starts them as a reader of answers. */
  keep: async (db: Database, caller: Caller, report: NewReport, now: Date): Promise<void> => {
    checkPicture(report)
    const waiting = await db
      .select({ many: count() })
      .from(sentReport)
      .where(eq(sentReport.reporter, caller.userId))
      .get()
    if ((waiting?.many ?? 0) >= MOST_WAITING)
      refuse(429, 'unavailable', 'Many of your reports still wait to go out. Try again later')

    const { id, kind, title, details, version = RELEASE, context, ...rest } = report
    const by = caller.kind === 'agent' ? [['Sent by', 'an agent of theirs']] : []
    const whole = JSON.stringify({
      ...rest,
      id,
      kind,
      title,
      details,
      version,
      reporter: { id: caller.userId, name: await namesOf(db, caller.userId), kind: 'account' },
      context: [...context, ['Role', caller.role], ...by],
    })
    const tryAt = new Date(now.getTime() + Handover.FIRST_WAIT_MS)
    const row = { id, reporter: caller.userId, at: now, kind, title, details, whole, tryAt }
    await db.batch([
      db.insert(sentReport).values(row).onConflictDoNothing(),
      db.insert(reportReader).values({ userId: caller.userId, readAt: now }).onConflictDoNothing(),
    ])
    telemetry.trace('reports', 'a report was written down', {
      report: id,
      kind,
      callerKind: caller.kind,
      hasPicture: report.picture !== null,
    })
  },

  /** All of one member, the newest first. What waits here is read first, for it may leave while Reflex is asked. */
  seenBy: async (
    db: Database,
    reflex: Reflex | null,
    userId: string,
    now: Date,
  ): Promise<SeenReports> => {
    const [waiting, reader] = await db.batch([
      db
        .select({
          id: sentReport.id,
          at: sentReport.at,
          kind: sentReport.kind,
          title: sentReport.title,
          details: sentReport.details,
        })
        .from(sentReport)
        .where(eq(sentReport.reporter, userId))
        .orderBy(desc(sentReport.at)),
      db.select().from(reportReader).where(eq(reportReader.userId, userId)),
    ])
    const readAt = reader[0]?.readAt
    const asOf = now.toISOString()
    if (!readAt) return { isWhole: true, points: NO_POINTS, reports: [], asOf }

    const told = (await reflex?.reportsOf(userId)) ?? null
    const there = new Set(told?.reports.map(({ id }) => id))
    const saved = waiting.flatMap(({ at, ...words }): SeenReport[] =>
      there.has(words.id)
        ? []
        : [
            {
              ...words,
              number: null,
              at: at.toISOString(),
              stands: 'saved',
              changed: at.toISOString(),
              hasPicture: false,
              answers: [],
              stars: null,
              points: 0,
              isNew: false,
            },
          ],
    )
    const known = (told?.reports ?? []).map((report) => ({
      ...report,
      isNew: report.answers.some(({ at }) => Date.parse(at) > readAt.getTime()),
    }))
    return {
      isWhole: told !== null,
      points: told?.points ?? NO_POINTS,
      reports: [...saved, ...known],
      asOf,
    }
  },

  /** How many answers this member did not read yet; whoever never reported is asked about nowhere. */
  newsOf: async (db: Database, reflex: Reflex | null, userId: string): Promise<number> => {
    const reader = await db.select().from(reportReader).where(eq(reportReader.userId, userId)).get()
    return reader ? ((await reflex?.newsOf(userId, reader.readAt)) ?? 0) : 0
  },

  /** What was answered until then was read; an older page never takes that back. */
  read: async (db: Database, userId: string, asOf: Date, now: Date): Promise<void> => {
    const until = Math.min(asOf.getTime(), now.getTime())
    await db
      .update(reportReader)
      .set({ readAt: sql`max(${reportReader.readAt}, ${until})` })
      .where(eq(reportReader.userId, userId))
  },
} as const
