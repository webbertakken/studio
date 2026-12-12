// Asset deliveries (connected-apps.md, Destinations): an asset sent to a connected app's destination,
// signed with the app's secret, retried with backoff, every attempt in the audit log.
import { and, asc, eq, lte } from 'drizzle-orm'
import { open } from '../../../server/crypto/seal'
import type { Database } from '../../../server/db/database'
import { getAssetMeta } from '../../../server/storage/assetMeta'
import { moduleApi } from '../../../shared/apiPaths'
import { telemetry } from '../../../shared/telemetry'
import { recordAudit } from '../../team/server/team'
import { SECRET_PURPOSE } from './apps'
import { assetDelivery, connectedApp, type DeliveryStatus } from './schema'

/** Waits after each failed attempt (connected-apps.md): 1 min, 5 min, 30 min, 2 h, 12 h; then it fails. */
export const RETRY_DELAYS_MS: ReadonlyArray<number> = [
  60_000,
  5 * 60_000,
  30 * 60_000,
  2 * 60 * 60_000,
  12 * 60 * 60_000,
]

const ATTEMPT_TIMEOUT_MS = 15_000
const REASON_MAX = 500

/** An asset folder: `<project>/<kind>/<name>`, each a safe segment. */
export const ASSET_FOLDER = /^[a-zA-Z0-9_-]{1,64}\/[a-z][a-z0-9_]{0,31}\/[a-zA-Z0-9._-]{1,128}$/

export type DeliveryView = {
  readonly id: string
  readonly appId: string
  readonly destinationId: string
  readonly asset: string
  readonly status: DeliveryStatus
  readonly attempts: number
  readonly nextAttemptAt: string | null
  readonly lastError: string | null
  readonly sentAt: string
  readonly deliveredAt: string | null
}

type DeliveryRow = typeof assetDelivery.$inferSelect

const viewOf = (row: DeliveryRow): DeliveryView => ({
  id: row.id,
  appId: row.appId,
  destinationId: row.destinationId,
  asset: row.asset,
  status: row.status,
  attempts: row.attempts,
  nextAttemptAt: row.nextAttemptAt?.toISOString() ?? null,
  lastError: row.lastError,
  sentAt: row.sentAt.toISOString(),
  deliveredAt: row.deliveredAt?.toISOString() ?? null,
})

export type DeliveryRefusal =
  | 'bad_asset'
  | 'app_not_found'
  | 'destination_not_found'
  | 'kind_not_accepted'
  | 'asset_not_found'
  | 'delivery_not_found'

export type DeliveryOutcome<Value> =
  | { readonly ok: true; readonly value: Value }
  | { readonly ok: false; readonly refusal: DeliveryRefusal; readonly message: string }

const refused = (refusal: DeliveryRefusal, message: string): DeliveryOutcome<never> => ({
  ok: false,
  refusal,
  message,
})

/** What a delivery needs from the world: the database, the assets, the clock and the network. */
export type DeliveryWorld = {
  readonly db: Database
  readonly bucket: R2Bucket
  readonly studioOrigin: string
  readonly rootSecret: string
  readonly fetcher: typeof fetch
  readonly now: () => Date
}

/** The newest file of an asset folder, `latest.<ext>`, or null when it has none. */
export const latestFileOf = async (bucket: R2Bucket, folder: string) => {
  const listed = await bucket.list({
    prefix: `${folder}/latest.`,
    limit: 1,
    include: ['httpMetadata'],
  })
  const [object] = listed.objects
  return object ?? null
}

const hex = (bytes: ArrayBuffer): string =>
  [...new Uint8Array(bytes)].map((byte) => byte.toString(16).padStart(2, '0')).join('')

/** `t=<unix seconds>,v1=<hex HMAC-SHA-256 of "<t>.<body>">`, as the app verifies it. */
export const signatureOf = async (secret: string, body: string, at: Date): Promise<string> => {
  const seconds = Math.floor(at.getTime() / 1000)
  const key = await crypto.subtle.importKey(
    'raw',
    new TextEncoder().encode(secret),
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign'],
  )
  const mac = await crypto.subtle.sign('HMAC', key, new TextEncoder().encode(`${seconds}.${body}`))
  return `t=${seconds},v1=${hex(mac)}`
}

/** The body an app receives: the asset, its versions, and room for provenance and credit. */
const payloadOf = async (world: DeliveryWorld, row: DeliveryRow, latest: R2Object) => {
  const [project = '', kind = '', name = ''] = row.asset.split('/')
  const meta = await getAssetMeta(world.bucket, project, kind, name)
  return JSON.stringify({
    deliveryId: row.id,
    destinationId: row.destinationId,
    asset: {
      key: row.asset,
      project,
      kind,
      name,
      url: `${world.studioOrigin}${moduleApi('generation')}/assets/${latest.key}`,
      contentType: latest.httpMetadata?.contentType ?? null,
      bytes: latest.size,
    },
    versions: meta?.versions ?? [],
    provenance: null,
    creditLine: null,
  })
}

const reasonOf = async (response: Response): Promise<string> =>
  `${response.status}: ${(await response.text().catch(() => '')).slice(0, REASON_MAX)}`

/** One attempt: sent, its answer recorded, the next attempt planned or the delivery settled. */
export const attemptDelivery = async (
  world: DeliveryWorld,
  row: DeliveryRow,
): Promise<DeliveryView> => {
  const now = world.now()
  const app = await world.db.select().from(connectedApp).where(eq(connectedApp.id, row.appId)).get()
  const destination = app?.manifest.destinations.find((each) => each.id === row.destinationId)
  const latest = await latestFileOf(world.bucket, row.asset)
  let outcome: {
    readonly delivered: boolean
    readonly final: boolean
    readonly reason: string | null
  }
  if (app?.status !== 'approved' || !app.sealedSecret || !destination) {
    outcome = {
      delivered: false,
      final: true,
      reason: 'the app or its destination is gone or disabled',
    }
  } else if (!latest) {
    outcome = { delivered: false, final: true, reason: 'the asset has no file' }
  } else {
    const body = await payloadOf(world, row, latest)
    const secret = await open(world.rootSecret, SECRET_PURPOSE, app.sealedSecret)
    try {
      const response = await world.fetcher(destination.endpoint, {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          'idempotency-key': row.id,
          'studio-signature': await signatureOf(secret, body, now),
        },
        body,
        redirect: 'error',
        signal: AbortSignal.timeout(ATTEMPT_TIMEOUT_MS),
      })
      const permanent =
        response.status >= 400 && response.status < 500 && ![408, 429].includes(response.status)
      outcome = response.ok
        ? { delivered: true, final: true, reason: null }
        : { delivered: false, final: permanent, reason: await reasonOf(response) }
    } catch (error) {
      outcome = {
        delivered: false,
        final: false,
        reason: error instanceof Error ? error.message.slice(0, REASON_MAX) : 'unreachable',
      }
    }
  }
  const attempts = row.attempts + 1
  const delay = RETRY_DELAYS_MS[attempts - 1]
  const status: DeliveryStatus = outcome.delivered
    ? 'delivered'
    : outcome.final || delay === undefined
      ? 'failed'
      : 'pending'
  const next: DeliveryRow = {
    ...row,
    status,
    attempts,
    nextAttemptAt:
      status === 'pending' && delay !== undefined ? new Date(now.getTime() + delay) : null,
    lastError: outcome.reason,
    deliveredAt: outcome.delivered ? now : null,
  }
  await world.db
    .update(assetDelivery)
    .set({
      status: next.status,
      attempts: next.attempts,
      nextAttemptAt: next.nextAttemptAt,
      lastError: next.lastError,
      deliveredAt: next.deliveredAt,
    })
    .where(eq(assetDelivery.id, row.id))
  await recordAudit(
    world.db,
    {
      action: 'delivery.attempted',
      actorId: null,
      subjectId: row.id,
      detail: { appId: row.appId, asset: row.asset, attempt: String(attempts), status },
    },
    now,
  )
  const fields = { deliveryId: row.id, appId: row.appId, attempts, reason: outcome.reason }
  if (status === 'failed') telemetry.degraded('apps', 'delivery failed', fields)
  else if (status === 'pending')
    telemetry.transient('apps', 'delivery attempt failed; retrying', fields)
  else telemetry.trace('apps', 'delivered', fields)
  return viewOf(next)
}

/** Send an asset to an app's destination: checked, recorded, then attempted at once. */
export const sendAsset = async (
  world: DeliveryWorld,
  input: {
    readonly appId: string
    readonly destinationId: string
    readonly asset: string
    readonly actorId: string
  },
): Promise<DeliveryOutcome<DeliveryView>> => {
  if (!ASSET_FOLDER.test(input.asset))
    return refused('bad_asset', 'An asset is named <project>/<kind>/<name>')
  const app = await world.db
    .select()
    .from(connectedApp)
    .where(eq(connectedApp.id, input.appId))
    .get()
  if (app?.status !== 'approved') return refused('app_not_found', `No approved app ${input.appId}`)
  const destination = app.manifest.destinations.find((each) => each.id === input.destinationId)
  if (!destination)
    return refused(
      'destination_not_found',
      `${app.manifest.name} has no destination ${input.destinationId}`,
    )
  const kind = input.asset.split('/')[1] ?? ''
  if (!destination.kinds.includes(kind))
    return refused(
      'kind_not_accepted',
      `${destination.label} takes ${destination.kinds.join(', ')}, not ${kind}`,
    )
  if (!(await latestFileOf(world.bucket, input.asset)))
    return refused('asset_not_found', `No asset ${input.asset}`)
  const now = world.now()
  const row: DeliveryRow = {
    id: crypto.randomUUID(),
    appId: input.appId,
    destinationId: input.destinationId,
    asset: input.asset,
    status: 'pending',
    attempts: 0,
    nextAttemptAt: now,
    lastError: null,
    sentBy: input.actorId,
    sentAt: now,
    deliveredAt: null,
  }
  await world.db.insert(assetDelivery).values(row)
  await recordAudit(
    world.db,
    {
      action: 'delivery.sent',
      actorId: input.actorId,
      subjectId: row.id,
      detail: { appId: row.appId, destinationId: row.destinationId, asset: row.asset },
    },
    now,
  )
  return { ok: true, value: await attemptDelivery(world, row) }
}

/** Send a failed delivery again: its attempts start over. */
export const sendAgain = async (
  world: DeliveryWorld,
  id: string,
): Promise<DeliveryOutcome<DeliveryView>> => {
  const row = await world.db.select().from(assetDelivery).where(eq(assetDelivery.id, id)).get()
  if (!row) return refused('delivery_not_found', `No delivery ${id}`)
  return { ok: true, value: await attemptDelivery(world, { ...row, attempts: 0 }) }
}

export const deliveriesOf = async (
  db: Database,
  asset: string,
): Promise<ReadonlyArray<DeliveryView>> =>
  (
    await db
      .select()
      .from(assetDelivery)
      .where(eq(assetDelivery.asset, asset))
      .orderBy(asc(assetDelivery.sentAt))
      .all()
  ).map((row) => viewOf(row))

/** The cron's sweep: every pending delivery whose next attempt is due, a few at a time. */
export const attemptDueDeliveries = async (world: DeliveryWorld, limit = 20): Promise<number> => {
  const due = await world.db
    .select()
    .from(assetDelivery)
    .where(and(eq(assetDelivery.status, 'pending'), lte(assetDelivery.nextAttemptAt, world.now())))
    .orderBy(asc(assetDelivery.nextAttemptAt))
    .limit(limit)
    .all()
  for (const row of due) await attemptDelivery(world, row)
  return due.length
}
