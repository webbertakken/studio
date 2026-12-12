// Review as the API shows it (information-architecture.md, Review; public-api.md, Review).
import { z } from 'zod'

export const verdicts = ['accept', 'reject', 'skip'] as const

export type Verdict = (typeof verdicts)[number]

export const reviewItemSchema = z.object({
  id: z.string(),
  asset: z.string(),
  project: z.string(),
  kind: z.string(),
  title: z.string(),
  model: z.string().nullable(),
  status: z.enum(['waiting', 'accepted', 'rejected']),
  sentBy: z.object({ id: z.string(), name: z.string() }),
  sentAt: z.number(),
  decidedAt: z.number().nullable(),
  reason: z.string().nullable(),
  /** Where its newest file downloads from; null when the file is gone. */
  url: z.string().nullable(),
})

export type ReviewItem = z.infer<typeof reviewItemSchema>

export const reviewQueueSchema = z.object({
  id: z.string(),
  waiting: z.number(),
  decided: z.number(),
})

export type ReviewQueue = z.infer<typeof reviewQueueSchema>

export const reviewQueuesSchema = z.object({
  items: z.array(reviewQueueSchema),
  nextCursor: z.null(),
})

/** The next item of a queue, and where the queue stands ("n of m"). */
export const nextItemSchema = z.object({
  item: reviewItemSchema.nullable(),
  position: z.number(),
  total: z.number(),
})

export const sendToReviewSchema = z.object({
  asset: z.string().max(260),
  title: z.string().trim().min(1).max(300),
  model: z.string().max(120).nullable().optional(),
})

export const verdictSchema = z.object({
  itemId: z.string().max(64),
  verdict: z.enum(verdicts),
  reason: z.string().trim().max(500).optional(),
})
