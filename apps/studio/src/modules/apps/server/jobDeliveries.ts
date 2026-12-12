/**
 * Job deliveries (connected-apps.md, Destinations): a caller that queues a job or a run may name an app destination
 * for its file. The studio remembers it, and starts the delivery the first time the job reads as done; a refusal
 * (the file not there yet) leaves it to start on a later read.
 */
import { and, eq, isNull } from 'drizzle-orm'
import type { Database } from '../../../server/db/database'
import { telemetry } from '../../../shared/telemetry'
import { type DeliveryWorld, sendAsset } from './deliveries'
import { connectedApp, jobDeliveryTarget } from './schema'

export type DeliverTo = { readonly app: string; readonly destination: string }

export type DeliverToRefusal = { readonly ok: false; readonly reason: string }

/** Whether the named destination exists on an approved app and takes the file's kind. */
export const checkDeliverTo = async (
  db: Database,
  deliverTo: DeliverTo,
  asset: string,
): Promise<{ readonly ok: true } | DeliverToRefusal> => {
  const app = await db.select().from(connectedApp).where(eq(connectedApp.id, deliverTo.app)).get()
  if (app?.status !== 'approved') return { ok: false, reason: `No approved app ${deliverTo.app}` }
  const destination = app.manifest.destinations.find((each) => each.id === deliverTo.destination)
  if (!destination)
    return { ok: false, reason: `${app.manifest.name} has no destination ${deliverTo.destination}` }
  const kind = asset.split('/')[1] ?? ''
  if (!destination.kinds.includes(kind))
    return {
      ok: false,
      reason: `${destination.label} takes ${destination.kinds.join(', ')}, not ${kind}`,
    }
  return { ok: true }
}

/** Remember where a job's file goes; queuing the job again delivers its next file again, to its latest target. */
export const rememberDeliverTo = async (
  db: Database,
  target: {
    readonly jobId: string
    readonly deliverTo: DeliverTo
    readonly asset: string
    readonly requestedBy: string
  },
  now: Date,
): Promise<void> => {
  await db
    .insert(jobDeliveryTarget)
    .values({
      jobId: target.jobId,
      appId: target.deliverTo.app,
      destinationId: target.deliverTo.destination,
      asset: target.asset,
      requestedBy: target.requestedBy,
      deliveryId: null,
      createdAt: now,
    })
    .onConflictDoUpdate({
      target: jobDeliveryTarget.jobId,
      set: {
        appId: target.deliverTo.app,
        destinationId: target.deliverTo.destination,
        asset: target.asset,
        requestedBy: target.requestedBy,
        deliveryId: null,
        createdAt: now,
      },
    })
  telemetry.trace('apps', 'job delivery remembered', {
    jobId: target.jobId,
    appId: target.deliverTo.app,
    destinationId: target.deliverTo.destination,
  })
}

/** Start a done job's delivery once; answers the delivery id, or null when there is none to start. */
export const deliverDoneJob = async (
  world: DeliveryWorld,
  jobId: string,
): Promise<string | null> => {
  const target = await world.db
    .select()
    .from(jobDeliveryTarget)
    .where(and(eq(jobDeliveryTarget.jobId, jobId), isNull(jobDeliveryTarget.deliveryId)))
    .get()
  if (!target) return null
  const sent = await sendAsset(world, {
    appId: target.appId,
    destinationId: target.destinationId,
    asset: target.asset,
    actorId: target.requestedBy,
  })
  if (!sent.ok) {
    telemetry.degraded('apps', 'job delivery not started', {
      jobId,
      refusal: sent.refusal,
      reason: sent.message,
    })
    return null
  }
  // Only the first read that starts it records it; a racing read's delivery is a harmless second send.
  await world.db
    .update(jobDeliveryTarget)
    .set({ deliveryId: sent.value.id })
    .where(and(eq(jobDeliveryTarget.jobId, jobId), isNull(jobDeliveryTarget.deliveryId)))
  telemetry.trace('apps', 'job delivery started', { jobId, deliveryId: sent.value.id })
  return sent.value.id
}

/** `deliverDoneJob` for a read that must never fail on it: any error is logged and the read answers as it would. */
export const deliverDoneJobSafely = async (
  world: () => DeliveryWorld,
  jobId: string,
): Promise<string | null> => {
  try {
    return await deliverDoneJob(world(), jobId)
  } catch (error) {
    telemetry.degraded('apps', 'job delivery could not start', { jobId, error })
    return null
  }
}
