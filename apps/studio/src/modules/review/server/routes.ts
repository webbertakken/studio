// Review's routes (public-api.md, Review): reviewers read queues and give verdicts; anybody who
// makes sends work to review.
import { Hono } from 'hono'
import { z } from 'zod'
import { type CallerContext, requireScope } from '../../../server/caller'
import { database } from '../../../server/db/database'
import { refuse } from '../../../server/errors'
import { sendToReviewSchema, verdictSchema } from '../../../shared/review'
import {
  giveVerdict,
  nextInQueue,
  type ReviewOutcome,
  reviewQueues,
  reviewsOf,
  sendToReview,
  undoVerdict,
} from './review'

const parseBody = async <Schema extends z.ZodType>(
  request: Request,
  schema: Schema,
): Promise<z.infer<Schema>> => {
  const parsed = schema.safeParse(await request.json().catch(() => undefined))
  if (parsed.success) return parsed.data
  return refuse(400, 'bad_request', z.prettifyError(parsed.error))
}

const settle = <Value>(outcome: ReviewOutcome<Value>): Value => {
  if (outcome.ok) return outcome.value
  if (outcome.refusal === 'asset_not_found') return refuse(404, 'asset_not_found', outcome.message)
  if (outcome.refusal === 'not_found') return refuse(404, 'not_found', outcome.message)
  if (outcome.refusal === 'bad_asset') return refuse(400, 'bad_asset', outcome.message)
  return refuse(400, 'bad_request', outcome.message)
}

const worldOf = (env: CallerContext['Bindings']) => ({
  db: database(env.STUDIO_DB),
  bucket: env.STUDIO_ASSETS,
})

export const reviewRoutes = new Hono<CallerContext>()
  .post('/review/items', async (context) => {
    const caller = requireScope(context.get('caller'), 'review:write')
    const { asset, title, model } = await parseBody(context.req.raw, sendToReviewSchema)
    const item = settle(
      await sendToReview(
        worldOf(context.env),
        { asset, title, model: model ?? null, actorId: caller.userId },
        new Date(),
      ),
    )
    return context.json(item, 201)
  })
  .get('/review/items', async (context) => {
    requireScope(context.get('caller'), 'review:read')
    const asset =
      context.req.query('asset') ?? refuse(400, 'bad_request', 'Name the asset: ?asset=')
    return context.json({ items: await reviewsOf(worldOf(context.env), asset), nextCursor: null })
  })
  .get('/review/queues', async (context) => {
    requireScope(context.get('caller'), 'review:read')
    return context.json({
      items: await reviewQueues(database(context.env.STUDIO_DB)),
      nextCursor: null,
    })
  })
  .get('/review/queues/:id/next', async (context) => {
    requireScope(context.get('caller'), 'review:read')
    const skipped = (context.req.query('skip') ?? '').split(',').filter(Boolean).slice(0, 200)
    return context.json(await nextInQueue(worldOf(context.env), context.req.param('id'), skipped))
  })
  .post('/review/verdicts', async (context) => {
    const caller = requireScope(context.get('caller'), 'review:write')
    const { itemId, verdict, reason } = await parseBody(context.req.raw, verdictSchema)
    if (verdict === 'skip') return context.body(null, 204)
    return context.json(
      settle(
        await giveVerdict(
          worldOf(context.env),
          { itemId, verdict, reason: reason || null, actorId: caller.userId },
          new Date(),
        ),
      ),
    )
  })
  .delete('/review/verdicts/:id', async (context) => {
    const caller = requireScope(context.get('caller'), 'review:write')
    return context.json(
      settle(
        await undoVerdict(
          worldOf(context.env),
          { itemId: context.req.param('id'), actorId: caller.userId },
          new Date(),
        ),
      ),
    )
  })
