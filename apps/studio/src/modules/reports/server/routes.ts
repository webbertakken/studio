// The reports' routes (docs/specs/012-reports/reports.md): what a member, or their agent, says of the studio, how it stands,
// and what came back. Every one is about the caller's own reports alone; a connected app has none.
import { type Context, Hono } from 'hono'
import { type CallerContext, requireCaller, resolveCaller } from '../../../server/caller'
import { database } from '../../../server/db/database'
import { retryableD1 } from '../../../server/db/withD1Retry'
import { refuse } from '../../../server/errors'
import { defer } from '../../../server/shared/defer'
import { parseBody } from '../../../server/shared/parseBody'
import { boundedBytes } from '../../../shared/kernel'
import {
  newReport,
  readUntil,
  REPORT_BODY_BYTES,
  type SeenReports,
  starsGiven,
} from '../../../shared/reports/reportsApi'
import { Handover } from './handover'
import { type Reflex, reflexOf } from './reflex'
import { Reports } from './reports'

const opened = (context: Context<CallerContext>) => {
  const caller = requireCaller(context.get('caller'))
  if (caller.kind === 'app')
    return refuse(403, 'members_only', 'A connected app may not report for a member')
  return {
    caller,
    db: database(retryableD1(context.env.STUDIO_DB)),
    reflex: reflexOf(context.env),
  }
}

const NUMBER = /^[1-9]\d{0,8}$/

const numberIn = (written: string | undefined): number =>
  written !== undefined && NUMBER.test(written) ? Number(written) : noSuchReport()

const noSuchReport = (): never => refuse(404, 'not_found', 'There is no such report')

const away = (): never =>
  refuse(503, 'unavailable', 'What became of it could not be read just now. Try again')

/** A picture of theirs, as Reflex keeps it: it never changes, and is nobody else's. */
const pictureOf = async (
  context: Context<CallerContext>,
  ask: (reflex: Reflex, userId: string) => Promise<Response | null>,
): Promise<Response> => {
  const { caller, reflex } = opened(context)
  const found = reflex && (await ask(reflex, caller.userId))
  if (!found) return away()
  if (found.status === 404) return noSuchReport()
  if (!found.ok) return away()
  return new Response(found.body, {
    headers: {
      'content-type': found.headers.get('content-type') ?? 'application/octet-stream',
      'cache-control': 'private, max-age=86400',
      'content-security-policy': "default-src 'none'; sandbox",
      'x-content-type-options': 'nosniff',
    },
  })
}

/** The body's JSON, or a 413 past what a report may hold. */
const readReport = async (request: Request) => {
  const bytes = await boundedBytes(request, REPORT_BODY_BYTES)
  if (bytes === null) return refuse(413, 'bad_request', 'That is more than a report may hold')
  return parseBody(new Request(request.url, { method: 'POST', body: bytes }), newReport)
}

export const reportsRoutes = new Hono<CallerContext>()
  .use(resolveCaller)
  .post('/', async (context) => {
    const { caller, db } = opened(context)
    const report = await readReport(context.req.raw)
    await Reports.keep(db, caller, report, new Date())
    defer(context, Handover.now(context.env, report.id, new Date()))
    return context.json({ id: report.id }, 201)
  })
  .get('/', async (context) => {
    const { caller, db, reflex } = opened(context)
    const seen = await Reports.seenBy(db, reflex, caller.userId, new Date())
    return context.json(seen satisfies SeenReports)
  })
  .get('/news', async (context) => {
    const { caller, db, reflex } = opened(context)
    return context.json({ news: await Reports.newsOf(db, reflex, caller.userId) })
  })
  .post('/read', async (context) => {
    const { caller, db } = opened(context)
    const { asOf } = await parseBody(context.req.raw, readUntil)
    await Reports.read(db, caller.userId, new Date(asOf), new Date())
    return context.body(null, 204)
  })
  .post('/:number/stars', async (context) => {
    const { caller, reflex } = opened(context)
    const number = numberIn(context.req.param('number'))
    const stars = await parseBody(context.req.raw, starsGiven)
    const taken = reflex && (await reflex.star(caller.userId, number, stars))
    if (!taken) return away()
    if (taken.status === 404) return noSuchReport()
    if (taken.status === 409) return refuse(409, 'conflict', 'It has no answer yet')
    if (!taken.ok) return away()
    return context.body(null, 204)
  })
  .get('/:number/picture', (context) =>
    pictureOf(context, (reflex, userId) =>
      reflex.picture(userId, numberIn(context.req.param('number')), null),
    ),
  )
  .get('/:number/answers/:nth/picture', (context) =>
    pictureOf(context, (reflex, userId) =>
      reflex.picture(
        userId,
        numberIn(context.req.param('number')),
        numberIn(context.req.param('nth')),
      ),
    ),
  )
