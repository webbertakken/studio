import { z } from 'zod'
// Review's calls from the app (public-api.md, Review), and sending an approved asset on to a
// connected app's destination (connected-apps.md, Destinations).
import { callApi, jsonBody } from '../../../client/api'
import {
  nextItemSchema,
  reviewItemSchema,
  reviewQueuesSchema,
  type Verdict,
} from '../../../shared/review'

export const loadQueues = async () => {
  const result = await callApi('/review/queues', reviewQueuesSchema)
  if (!result.ok) throw new Error(result.error.error)
  return result.value.items
}

export const reviewApi = {
  next: (queue: string, skipped: ReadonlyArray<string>) =>
    callApi(
      `/review/queues/${encodeURIComponent(queue)}/next${skipped.length > 0 ? `?skip=${skipped.join(',')}` : ''}`,
      nextItemSchema,
    ),
  verdict: (itemId: string, verdict: Exclude<Verdict, 'skip'>, reason?: string) =>
    callApi('/review/verdicts', reviewItemSchema, {
      method: 'POST',
      ...jsonBody(reason ? { itemId, verdict, reason } : { itemId, verdict }),
    }),
  undo: (itemId: string) =>
    callApi(`/review/verdicts/${itemId}`, reviewItemSchema, { method: 'DELETE' }),
  send: (asset: string, title: string, model: string | null) =>
    callApi('/review/items', reviewItemSchema, {
      method: 'POST',
      ...jsonBody({ asset, title, model }),
    }),
  deliver: (appId: string, destinationId: string, asset: string) =>
    callApi(
      `/apps/${appId}/destinations/${destinationId}/deliveries`,
      z.object({ id: z.string() }).loose(),
      { method: 'POST', ...jsonBody({ asset }) },
    ),
} as const

export type ReviewApi = typeof reviewApi
