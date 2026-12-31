// Review (information-architecture.md, Review): send an asset to its project's queue, read the
// queues and their next item, give a verdict, undo it. Every verdict is in the team's audit log.
import { and, asc, count, eq } from 'drizzle-orm'
import { user } from '../../../server/auth/schema'
import type { Database } from '../../../server/db/database'
import { AssetFolder } from '../../../server/storage/assetFolder'
import { OpenAsset } from '../../../server/storage/openAsset'
import { isPrivateAssetKey } from '../../../server/storage/privateAssets'
import type { ReviewItem, ReviewQueue, Verdict } from '../../../shared/review'
import { personName } from '../../../shared/team'
import { telemetry } from '../../../shared/telemetry'
import { latestFileOf } from '../../apps/server/deliveries'
import { recordAudit } from '../../team/server/team'
import { type ReviewStatus, reviewItem } from './schema'

export type ReviewRefusal = 'bad_asset' | 'asset_not_found' | 'not_found' | 'reason_needed'

export type ReviewOutcome<Value> =
  | { readonly ok: true; readonly value: Value }
  | { readonly ok: false; readonly refusal: ReviewRefusal; readonly message: string }

const refused = (refusal: ReviewRefusal, message: string): ReviewOutcome<never> => ({
  ok: false,
  refusal,
  message,
})

type Row = typeof reviewItem.$inferSelect

const viewOf = async (db: Database, bucket: R2Bucket, row: Row): Promise<ReviewItem> => {
  const [sender, latest] = await Promise.all([
    db
      .select({ id: user.id, name: user.name, email: user.email })
      .from(user)
      .where(eq(user.id, row.sentBy))
      .get(),
    latestFileOf(bucket, row.asset),
  ])
  return {
    id: row.id,
    asset: row.asset,
    project: row.project,
    kind: row.kind,
    title: row.title,
    model: row.model,
    status: row.status,
    sentBy: sender
      ? { id: sender.id, name: personName(sender) }
      : { id: row.sentBy, name: 'A former member' },
    sentAt: row.sentAt.getTime(),
    decidedAt: row.decidedAt?.getTime() ?? null,
    reason: row.reason,
    url: latest ? OpenAsset.pathOf(latest.key) : null,
  }
}

export const sendToReview = async (
  world: { readonly db: Database; readonly bucket: R2Bucket },
  input: {
    readonly asset: string
    readonly title: string
    readonly model: string | null
    readonly actorId: string
  },
  now: Date,
): Promise<ReviewOutcome<ReviewItem>> => {
  if (!AssetFolder.isOne(input.asset))
    return refused('bad_asset', 'An asset is named <project>/<kind>/<name>')
  if (isPrivateAssetKey(input.asset) || !(await latestFileOf(world.bucket, input.asset)))
    return refused('asset_not_found', `No asset ${input.asset}`)
  // An asset waits in its queue once; sending it again answers the waiting item.
  const waiting = await world.db
    .select()
    .from(reviewItem)
    .where(and(eq(reviewItem.asset, input.asset), eq(reviewItem.status, 'waiting')))
    .get()
  if (waiting) return { ok: true, value: await viewOf(world.db, world.bucket, waiting) }
  const [project = '', kind = ''] = input.asset.split('/')
  const row: Row = {
    id: crypto.randomUUID(),
    asset: input.asset,
    project,
    kind,
    title: input.title,
    model: input.model,
    status: 'waiting',
    sentBy: input.actorId,
    sentAt: now,
    decidedBy: null,
    decidedAt: null,
    reason: null,
  }
  await world.db.insert(reviewItem).values(row)
  telemetry.trace('review', 'sent to review', { itemId: row.id, project, kind })
  return { ok: true, value: await viewOf(world.db, world.bucket, row) }
}

export const reviewQueues = async (db: Database): Promise<ReadonlyArray<ReviewQueue>> => {
  const rows = await db
    .select({ project: reviewItem.project, status: reviewItem.status, items: count() })
    .from(reviewItem)
    .groupBy(reviewItem.project, reviewItem.status)
    .all()
  const queues = new Map<string, { waiting: number; decided: number }>()
  for (const row of rows) {
    const queue = queues.get(row.project) ?? { waiting: 0, decided: 0 }
    if (row.status === 'waiting') queue.waiting += row.items
    else queue.decided += row.items
    queues.set(row.project, queue)
  }
  return [...queues.entries()]
    .map(([id, queue]) => ({ id, ...queue }))
    .toSorted((left, right) => right.waiting - left.waiting || left.id.localeCompare(right.id))
}

/**
 * The oldest waiting item of a queue after the skipped ones, and where the queue stands: the
 * position counts what was decided plus the skipped, out of everything sent.
 */
export const nextInQueue = async (
  world: { readonly db: Database; readonly bucket: R2Bucket },
  queue: string,
  skipped: ReadonlyArray<string>,
): Promise<{
  readonly item: ReviewItem | null
  readonly position: number
  readonly total: number
}> => {
  const rows = await world.db
    .select()
    .from(reviewItem)
    .where(eq(reviewItem.project, queue))
    .orderBy(asc(reviewItem.sentAt))
    .all()
  const waiting = rows.filter((row) => row.status === 'waiting')
  const next = waiting.find((row) => !skipped.includes(row.id)) ?? null
  const decided = rows.length - waiting.length
  return {
    item: next ? await viewOf(world.db, world.bucket, next) : null,
    position: next ? decided + waiting.indexOf(next) + 1 : rows.length,
    total: rows.length,
  }
}

const statusOf: Record<Exclude<Verdict, 'skip'>, ReviewStatus> = {
  accept: 'accepted',
  reject: 'rejected',
}

export const giveVerdict = async (
  world: { readonly db: Database; readonly bucket: R2Bucket },
  input: {
    readonly itemId: string
    readonly verdict: Exclude<Verdict, 'skip'>
    readonly reason: string | null
    readonly actorId: string
  },
  now: Date,
): Promise<ReviewOutcome<ReviewItem>> => {
  const row = await world.db.select().from(reviewItem).where(eq(reviewItem.id, input.itemId)).get()
  if (!row) return refused('not_found', `No review item ${input.itemId}`)
  if (input.verdict === 'reject' && !input.reason)
    return refused('reason_needed', 'Say why it is rejected; its maker reads it')
  const decided: Row = {
    ...row,
    status: statusOf[input.verdict],
    decidedBy: input.actorId,
    decidedAt: now,
    reason: input.verdict === 'reject' ? input.reason : null,
  }
  await world.db
    .update(reviewItem)
    .set({
      status: decided.status,
      decidedBy: decided.decidedBy,
      decidedAt: decided.decidedAt,
      reason: decided.reason,
    })
    .where(eq(reviewItem.id, row.id))
  await recordAudit(
    world.db,
    {
      action: input.verdict === 'accept' ? 'review.accepted' : 'review.rejected',
      actorId: input.actorId,
      subjectId: row.id,
      detail: { asset: row.asset },
    },
    now,
  )
  telemetry.trace('review', 'verdict given', { itemId: row.id, verdict: input.verdict })
  return { ok: true, value: await viewOf(world.db, world.bucket, decided) }
}

/** Undo a verdict: the item waits again at its place in the queue. */
export const undoVerdict = async (
  world: { readonly db: Database; readonly bucket: R2Bucket },
  input: { readonly itemId: string; readonly actorId: string },
  now: Date,
): Promise<ReviewOutcome<ReviewItem>> => {
  const row = await world.db.select().from(reviewItem).where(eq(reviewItem.id, input.itemId)).get()
  if (!row) return refused('not_found', `No review item ${input.itemId}`)
  const back: Row = { ...row, status: 'waiting', decidedBy: null, decidedAt: null, reason: null }
  await world.db
    .update(reviewItem)
    .set({ status: 'waiting', decidedBy: null, decidedAt: null, reason: null })
    .where(eq(reviewItem.id, row.id))
  await recordAudit(
    world.db,
    {
      action: 'review.undone',
      actorId: input.actorId,
      subjectId: row.id,
      detail: { asset: row.asset },
    },
    now,
  )
  return { ok: true, value: await viewOf(world.db, world.bucket, back) }
}

/** What reviewers decided about an asset, newest first (Library shows it). */
export const reviewsOf = async (
  world: { readonly db: Database; readonly bucket: R2Bucket },
  asset: string,
): Promise<ReadonlyArray<ReviewItem>> => {
  const rows = await world.db.select().from(reviewItem).where(eq(reviewItem.asset, asset)).all()
  return Promise.all(
    rows
      .toSorted((left, right) => right.sentAt.getTime() - left.sentAt.getTime())
      .map((row) => viewOf(world.db, world.bucket, row)),
  )
}
