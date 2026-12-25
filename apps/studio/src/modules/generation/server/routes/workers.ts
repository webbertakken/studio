/**
 * Worker registration + WebSocket connect + admin list routes.
 *
 * The HTTP surface a Rust studio-worker hits:
 *  - `POST /workers/register-request` (no auth, rate-limited; creates a
 *    pending row in `workerRegistrationRequests`)
 *  - `GET  /workers/register-requests/:id` (registration-secret bearer;
 *    polled until the operator approves or rejects)
 *  - `GET  /workers/:id/probe` (worker auth token; proves a new host knows it)
 *  - `GET  /workers/:id/connect` (worker auth token, upgrades to WS)
 *  - `POST /workers/:id/jobs/:jobId/complete` (multipart image / audio /
 *    video bytes; lives in `queue.ts`)
 *
 * All other worker traffic — heartbeats, accept/reject, completeJson,
 * fail, log batches — flows as WS frames over the connection owned
 * by the DO.
 *
 * Admin endpoints (list Pending Workers, Approve, Reject) live under
 * the studio auth, mounted in `index.ts`.
 */

import { and, asc, desc, eq, isNotNull, sql } from 'drizzle-orm'
import { Hono, type Context } from 'hono'
import { requireStudioAdmin } from '../../../../server/auth/adminAccess'
import { user } from '../../../../server/auth/schema'
import { database as studioDatabase } from '../../../../server/db/database'
import { studioWorkers, workerRegistrationRequests } from '../../../../server/db/graphicsSchema'
import { JobMaker, jobsClosedTo } from '../../../../server/storage/privateProjects'
import {
  PENDING_WORKER_STATUSES,
  type AutoRegisterRequestResponse,
  type PendingWorkerView,
  type RegisterStatus,
  type WorkerCapabilities,
  type WorkerView,
} from '../../../../shared'
import { Reason, Withdrawal } from '../../../../shared/agentAccess'
import { bodyFields, decodedBody, memberOf, WholeSeconds } from '../../../../shared/kernel'
import { storedStrings } from '../../../../shared/storedJson'
import { telemetry } from '../../../../shared/telemetry'
import { decodeAutoRegisterRequest } from '../../../../shared/types/workerDecoders'
import type { GraphicsApp, WorkerApp } from '../types'
import {
  deriveWorkerAuthToken,
  hashToken,
  requireRegistrationSecret,
  requireWorkerToken,
} from '../workerAuth'
import { releaseClaimsHeldBy } from '../WorkerConnections/candidateSelection'
import {
  forwardConnect,
  notifyJobCreated,
  notifyWorkerDeleted,
  notifyWorkerPaused,
  readLiveWorkers,
} from '../WorkerConnections/doClient'
import { workerLiveStatus, type LiveWorker } from '../WorkerConnections/liveness'
import { WorkerRegistrationStore, type RegistrationRefusal } from '../workerRegistrations'
import { normaliseTimestamp, nowIso } from './timestamps'

/**
 * SQLite's `datetime('now')` returns naive UTC strings like `2026-05-16 14:10:43`; without a
 * timezone marker `new Date()` reads them as local time. `normaliseTimestamp` adds the `Z`.
 */
function parseSqliteTimestamp(value: string): number {
  return new Date(normaliseTimestamp(value)).getTime()
}

/** A worker's status: its live session decides, a worker without one is offline. */
function deriveStatus(
  live: LiveWorker | undefined,
  autoEnabled: boolean,
  now: number,
): WorkerView['status'] {
  if (!autoEnabled) return 'disabled'
  if (!live) return 'offline'
  return workerLiveStatus(live.lastHeartbeatAt, now, live.currentJobId !== null)
}

function freshnessSeconds(lastHeartbeatAt: number | null, now: number): number | null {
  if (lastHeartbeatAt === null) return null
  return WholeSeconds.elapsed(now - lastHeartbeatAt)
}

/** A stored request's status; one this build does not know is an error naming it. */
/** What a machine is said to be running when that is another member's private job. */
const PRIVATE_JOB_ID = 'private'

const pendingStatusOf = (status: string): PendingWorkerView['status'] => {
  const known = memberOf(PENDING_WORKER_STATUSES, status)
  if (known === null) throw new Error(`stored registration status ${status} is unknown`)
  return known
}

/** The answer to a decision on a request that is missing or no longer pending. */
function refuseDecision(
  c: Context<GraphicsApp>,
  requestId: string,
  refusal: RegistrationRefusal,
): Response {
  telemetry.trace('workers', 'registration decision refused', { requestId, ...refusal })
  if (refusal.outcome === 'notFound') return c.json({ error: 'pending request not found' }, 404)
  return c.json({ error: `request already ${refusal.status}` }, 409)
}

/** A registered worker on some machine, for a request's `sameMachineAs`. */
type MachineWorker = {
  readonly id: string
  readonly machineName: string
  readonly machineId: string
}

function rowToPendingView(
  row: typeof workerRegistrationRequests.$inferSelect,
  machineWorkers: readonly MachineWorker[],
): PendingWorkerView {
  return {
    id: row.id,
    installId: row.installId,
    machineName: row.machineName,
    username: row.username,
    label: row.label,
    agentVersion: row.agentVersion,
    engine: row.engine,
    vramTotalGb: row.vramTotalGb,
    vramThresholdGb: row.vramThresholdGb,
    supportedModels: storedStrings(row.supportedModels),
    sourceIp: row.sourceIp,
    userAgent: row.userAgent,
    status: pendingStatusOf(row.status),
    requestedAt: normaliseTimestamp(row.requestedAt),
    decidedAt: normaliseTimestamp(row.decidedAt),
    decidedBy: row.decidedBy,
    rejectionReason: row.rejectionReason,
    machineId: row.machineId,
    // A reinstall reads as such; the worker this request itself issued is not "another".
    sameMachineAs: machineWorkers
      .filter((worker) => worker.machineId === row.machineId && worker.id !== row.issuedWorkerId)
      .map(({ id, machineName }) => ({ id, machineName })),
  }
}

/** The settings a live session reports, in the Workers view's shape. */
function reportedSettings(capabilities: WorkerCapabilities): WorkerCapabilities {
  return {
    machineName: capabilities.machineName,
    username: capabilities.username,
    agentVersion: capabilities.agentVersion,
    engine: capabilities.engine,
    vramTotalGb: capabilities.vramTotalGb,
    vramThresholdGb: capabilities.vramThresholdGb,
    autoEnabled: capabilities.autoEnabled,
    autoStart: capabilities.autoStart,
    ...(capabilities.autoUpdate === undefined ? {} : { autoUpdate: capabilities.autoUpdate }),
    ...(capabilities.startMinimised === undefined
      ? {}
      : { startMinimised: capabilities.startMinimised }),
    ...(capabilities.userPresence === undefined ? {} : { userPresence: capabilities.userPresence }),
    ...(capabilities.onlyWhenIdle === undefined ? {} : { onlyWhenIdle: capabilities.onlyWhenIdle }),
    ...(capabilities.machineId === undefined ? {} : { machineId: capabilities.machineId }),
    supportedModels: [...capabilities.supportedModels],
  }
}

/** The settings the worker row holds as last written; unknown ones are left out. */
function storedSettings(row: typeof studioWorkers.$inferSelect): WorkerCapabilities {
  return {
    machineName: row.machineName,
    username: row.username,
    agentVersion: row.agentVersion,
    // The worker's self-reported engine passes straight through: the type is free-form (modern
    // workers report `multi`).
    engine: row.engine,
    vramTotalGb: row.vramTotalGb,
    vramThresholdGb: row.vramThresholdGb,
    autoEnabled: row.autoEnabled === 1,
    autoStart: row.autoStart === 1,
    ...(row.autoUpdate === null ? {} : { autoUpdate: row.autoUpdate === 1 }),
    ...(row.startMinimised === null ? {} : { startMinimised: row.startMinimised === 1 }),
    ...(row.userPresence === 'idle' || row.userPresence === 'active'
      ? { userPresence: row.userPresence }
      : {}),
    ...(row.onlyWhenIdle === null ? {} : { onlyWhenIdle: row.onlyWhenIdle === 1 }),
    ...(row.machineId === null ? {} : { machineId: row.machineId }),
    supportedModels: storedStrings(row.supportedModels),
  }
}

/** Admin routes, mounted under the studio auth in `index.ts`. */
export const workerAdminRoutes = new Hono<GraphicsApp>()

  .get('/workers', async (c) => {
    const database = c.get('database')
    let live: Map<string, LiveWorker>
    try {
      const sessions = await readLiveWorkers(c.env.WORKER_CONNECTIONS)
      live = new Map(sessions.map((session) => [session.workerId, session]))
    } catch (error) {
      telemetry.degraded('workers', 'Worker liveness unavailable; the Workers view answers 503', {
        error,
      })
      return c.json({ error: 'worker liveness unavailable' }, 503)
    }
    const rows = await database.select().from(studioWorkers)
    const now = Date.now()
    const jobIdOf = (row: (typeof rows)[number]): string | null => {
      const session = live.get(row.id)
      return session ? session.currentJobId : row.currentJobId
    }
    const hidden = await jobsClosedTo(
      c.env.STUDIO_DB,
      rows.map(jobIdOf).filter((id) => id !== null),
      { maker: JobMaker.of({ uid: c.get('uid'), app: c.get('app') }), role: c.get('role') },
    )

    const workers: WorkerView[] = rows.map((row) => {
      const currentJobId = jobIdOf(row)
      const session = live.get(row.id)
      const settings = session ? reportedSettings(session.capabilities) : storedSettings(row)
      const lastHeartbeatAt = session
        ? session.lastHeartbeatAt
        : row.lastHeartbeatAt
          ? parseSqliteTimestamp(row.lastHeartbeatAt)
          : null
      return {
        id: row.id,
        ...settings,
        paused: row.paused === 1,
        ...(row.ownerUid === null ? {} : { ownerUid: row.ownerUid }),
        ...(row.pausedAt === null ? {} : { pausedAt: normaliseTimestamp(row.pausedAt) }),
        ...(row.paused === 1 ? { pauseReason: row.pauseReason, pausedBy: row.pausedBy } : {}),
        status: deriveStatus(session, settings.autoEnabled, now),
        lastHeartbeatAt: lastHeartbeatAt === null ? null : new Date(lastHeartbeatAt).toISOString(),
        registeredAt: normaliseTimestamp(row.registeredAt),
        currentJobId:
          currentJobId !== null && hidden.has(currentJobId) ? PRIVATE_JOB_ID : currentJobId,
        freshnessSeconds: freshnessSeconds(lastHeartbeatAt, now),
      }
    })

    return c.json({ workers })
  })

  // PATCH /workers/:id — pause or resume a worker. Paused keeps its registration and connection,
  // lets the job it already holds finish, and offers it nothing new; the worker's own autoEnabled
  // toggle is untouched. A pause is a withdrawal: every actor but Webber in person says why, and the
  // reason stays on the row while it is held (worker-pool.md, "Studio hold"; agent-access.md).
  .patch('/workers/:id', requireStudioAdmin, async (c) => {
    const id = c.req.param('id')
    const body = await bodyFields(c.req)
    if (typeof body.paused !== 'boolean') {
      return c.json({ error: 'paused must be true or false' }, 400)
    }
    const reason = Reason.read(body.reason)
    if (!reason.ok) return c.json(Reason.refusal(reason.code), 400)
    const database = c.get('database')
    const worker = await database
      .select({ machineName: studioWorkers.machineName })
      .from(studioWorkers)
      .where(eq(studioWorkers.id, id))
      .get()
    if (!worker) return c.json({ error: 'worker not found' }, 404)
    const actor = c.get('actor')
    const paused = body.paused
    if (
      paused &&
      Withdrawal.missingReason({ actor, role: c.get('role') }, 'pause', reason.reason)
    ) {
      telemetry.trace('workers', 'pause refused without a reason', {
        workerId: id,
        actorKind: actor.kind,
        actor: actor.label,
      })
      return c.json({ ...Reason.refusal('reasonRequired'), withdrawal: 'pause' }, 400)
    }
    const hold = paused
      ? { pausedAt: nowIso(), pauseReason: reason.reason, pausedBy: actor.label }
      : { pausedAt: null, pauseReason: null, pausedBy: null }
    await database
      .update(studioWorkers)
      .set({ paused: paused ? 1 : 0, ...hold })
      .where(eq(studioWorkers.id, id))
      .run()
    // Stop its live session taking offers now, rather than at its next reconnect.
    await notifyWorkerPaused(c.env.WORKER_CONNECTIONS, id, paused)
    await c.get('auditLog').record({
      actor,
      action: paused ? 'workerPaused' : 'workerResumed',
      target: `worker:${id}`,
      detail: { machineName: worker.machineName, reason: reason.reason },
    })
    c.set('audited', true)
    telemetry.trace('workers', paused ? 'worker paused' : 'worker resumed', {
      workerId: id,
      machineName: worker.machineName,
      actorKind: actor.kind,
      reason: reason.reason,
    })
    return c.json({ ok: true, paused, ...hold })
  })

  // PUT /workers/:id/owner — whose machine it is (worker-pool.md, Own machines): the studio's owner says it, no agent,
  // as it opens private jobs to whoever sits at that machine.
  .put('/workers/:id/owner', requireStudioAdmin, async (c) => {
    const id = c.req.param('id')
    const { uid } = await bodyFields(c.req)
    if (uid !== null && typeof uid !== 'string') {
      return c.json({ error: 'uid is a member, or null for nobody' }, 400)
    }
    if (uid !== null) {
      const member = await studioDatabase(c.env.STUDIO_DB)
        .select({ role: user.role })
        .from(user)
        .where(eq(user.id, uid))
        .get()
      if (!member?.role) return c.json({ error: 'No such member' }, 404)
    }
    const changed = await c
      .get('database')
      .update(studioWorkers)
      .set({ ownerUid: uid })
      .where(eq(studioWorkers.id, id))
      .returning({ machineName: studioWorkers.machineName })
      .get()
    if (!changed) return c.json({ error: 'worker not found' }, 404)
    await c.get('auditLog').record({
      actor: c.get('actor'),
      action: 'workerOwned',
      target: `worker:${id}`,
      detail: { machineName: changed.machineName, isOwned: uid !== null },
    })
    c.set('audited', true)
    telemetry.trace('workers', 'a machine has an owner', { workerId: id, isOwned: uid !== null })
    return c.json({ ok: true, ownerUid: uid })
  })

  .delete('/workers/:id', requireStudioAdmin, async (c) => {
    const id = c.req.param('id')
    const database = c.get('database')
    const removed = await database
      .delete(studioWorkers)
      .where(eq(studioWorkers.id, id))
      .returning({ machineName: studioWorkers.machineName })
      .get()
    if (!removed) return c.json({ error: 'worker not found' }, 404)
    // Close any live WS session immediately (4004 worker_deleted) so the
    // deleted worker's already-open socket stops receiving offers. The DB
    // delete already invalidates future token auth; this closes the gap for
    // an in-flight connection. Best-effort (swallows its own errors).
    await notifyWorkerDeleted(c.env.WORKER_CONNECTIONS, id)
    // The session is gone, so it can claim nothing more: requeue whatever it held and offer it on.
    const released = await releaseClaimsHeldBy(database, id)
    for (const job of released) {
      await notifyJobCreated(c.env.WORKER_CONNECTIONS, job)
    }
    await c.get('auditLog').record({
      actor: c.get('actor'),
      action: 'workerRemoved',
      target: `worker:${id}`,
      detail: { machineName: removed.machineName, releasedJobs: released.length },
    })
    c.set('audited', true)
    return c.json({ ok: true, releasedJobIds: released.map((job) => job.jobId) })
  })

  // GET /workers/pending — list pending + recently-decided registration
  // requests so the operator can approve / reject from the dashboard.
  .get('/workers/pending', requireStudioAdmin, async (c) => {
    const database = c.get('database')
    const rows = await database
      .select()
      .from(workerRegistrationRequests)
      .orderBy(
        asc(
          sql`CASE ${workerRegistrationRequests.status} WHEN 'pending' THEN 0 WHEN 'rejected' THEN 1 ELSE 2 END`,
        ),
        desc(workerRegistrationRequests.requestedAt),
      )
      .all()
    const machineWorkers = await database
      .select({
        id: studioWorkers.id,
        machineName: studioWorkers.machineName,
        machineId: studioWorkers.machineId,
      })
      .from(studioWorkers)
      .where(isNotNull(studioWorkers.machineId))
      .all()
    const known = machineWorkers.flatMap((worker) =>
      worker.machineId === null ? [] : [{ ...worker, machineId: worker.machineId }],
    )
    return c.json({ pending: rows.map((row) => rowToPendingView(row, known)) })
  })

  // POST /workers/pending/:id/approve — issues the worker with an unguessable placeholder token hash
  // and links it to the request; the polling worker's next 30s tick sets and receives its real token.
  .post('/workers/pending/:id/approve', requireStudioAdmin, async (c) => {
    const requestId = c.req.param('id')
    const approval = await new WorkerRegistrationStore(c.get('database')).approve(
      requestId,
      c.get('uid'),
    )
    if (approval.outcome !== 'approved') return refuseDecision(c, requestId, approval)
    telemetry.trace('workers', 'registration approved', {
      requestId,
      workerId: approval.workerId,
    })
    return c.json({ workerId: approval.workerId, status: 'approved' as const })
  })

  // POST /workers/pending/:id/reject — marks the row rejected; the
  // polling worker surfaces the reason on its next tick and stops.
  .post('/workers/pending/:id/reject', requireStudioAdmin, async (c) => {
    const { reason: sentReason } = await bodyFields(c.req)
    if (sentReason !== undefined && typeof sentReason !== 'string') {
      return c.json({ error: 'reason must be a string' }, 400)
    }
    const reason = (sentReason ?? '').slice(0, 500)
    const requestId = c.req.param('id')
    const rejection = await new WorkerRegistrationStore(c.get('database')).reject(
      requestId,
      c.get('uid'),
      reason || null,
    )
    if (rejection.outcome !== 'rejected') return refuseDecision(c, requestId, rejection)
    telemetry.trace('workers', 'registration rejected', { requestId })
    return c.json({ status: 'rejected' as const })
  })

/** Worker-authenticated routes, mounted without the studio auth in `index.ts`. */
export const workerAgentRoutes = new Hono<WorkerApp>()

  // POST /workers/register-request — anyone, rate-limited by source IP.
  // Creates a pending row that the operator approves / rejects from the
  // studio dashboard.  Idempotent on `(sourceIp, installId)` —
  // re-submitting from the same install just returns the existing
  // requestId so the worker doesn't pile up duplicates while waiting.
  .post('/workers/register-request', async (c) => {
    const sourceIp = c.req.header('cf-connecting-ip') ?? c.req.header('x-forwarded-for') ?? ''
    if (c.env.REGISTER_REQUEST_RATE_LIMIT) {
      const decision = await c.env.REGISTER_REQUEST_RATE_LIMIT.limit({
        key: sourceIp || 'unknown-ip',
      })
      if (!decision.success) {
        return c.json({ error: 'rate limit exceeded; try again later' }, 429)
      }
    }

    const decoded = await decodedBody(c.req, decodeAutoRegisterRequest)
    if (!decoded.ok) return c.json({ error: decoded.reason }, 400)
    const body = decoded.value
    if (body.installId === '' || body.registrationSecretHash === '') {
      return c.json(
        { error: 'installId, registrationSecretHash and capabilities are required' },
        400,
      )
    }
    const cap = body.capabilities
    if (!cap.machineName || !cap.username) {
      return c.json(
        { error: 'capabilities.machineName and capabilities.username are required' },
        400,
      )
    }

    const database = c.get('database')

    // Idempotent dedup: if the same install already has a pending row
    // from this IP, return its id instead of creating a duplicate.
    const existing = await database
      .select({ id: workerRegistrationRequests.id })
      .from(workerRegistrationRequests)
      .where(
        and(
          eq(workerRegistrationRequests.installId, body.installId),
          eq(workerRegistrationRequests.status, 'pending'),
        ),
      )
      .get()
    if (existing) {
      const response: AutoRegisterRequestResponse = {
        requestId: existing.id,
        status: 'pending',
      }
      return c.json(response)
    }

    const requestId = `rr-${crypto.randomUUID()}`
    await database
      .insert(workerRegistrationRequests)
      .values({
        id: requestId,
        installId: body.installId,
        registrationSecretHash: body.registrationSecretHash,
        machineName: cap.machineName,
        username: cap.username,
        label: body.label ?? null,
        agentVersion: cap.agentVersion,
        engine: cap.engine,
        vramTotalGb: cap.vramTotalGb,
        vramThresholdGb: cap.vramThresholdGb,
        supportedModels: JSON.stringify([...cap.supportedModels]),
        sourceIp,
        userAgent: body.userAgent,
        machineId: cap.machineId ?? null,
      })
      .run()

    const response: AutoRegisterRequestResponse = {
      requestId,
      status: 'pending',
    }
    return c.json(response)
  })

  // GET /workers/register-requests/:id — polled by the worker every 30s
  // until terminal.  Auth is the raw `registration_secret` (Bearer).
  // The middleware verifies the secret hash and stashes the row on the
  // context so we don't fetch twice.
  .get('/workers/register-requests/:id', requireRegistrationSecret, async (c) => {
    const row = c.get('pendingRequest')
    if (row.status === 'pending') {
      const body: RegisterStatus = { status: 'pending' }
      return c.json(body)
    }
    if (row.status === 'approved') {
      // The token is derived from the registration secret, so every poll
      // returns the same one and the idempotent hash writes below never
      // invalidate a token the worker already holds.
      const registrationSecret = c.get('registrationSecret')
      if (!row.issuedWorkerId || !row.issuedAuthTokenHash) {
        return c.json({ error: 'approved row missing issued credentials' }, 500)
      }
      const authToken = await deriveWorkerAuthToken(registrationSecret, row.issuedWorkerId)
      const authTokenHash = await hashToken(authToken)
      const database = c.get('database')
      await database
        .update(studioWorkers)
        .set({ authTokenHash })
        .where(eq(studioWorkers.id, row.issuedWorkerId))
        .run()
      await database
        .update(workerRegistrationRequests)
        .set({ issuedAuthTokenHash: authTokenHash })
        .where(eq(workerRegistrationRequests.id, row.id))
        .run()
      const body: RegisterStatus = {
        status: 'approved',
        workerId: row.issuedWorkerId,
        authToken,
      }
      return c.json(body)
    }
    const body: RegisterStatus = {
      status: 'rejected',
      reason: row.rejectionReason ?? '',
    }
    return c.json(body)
  })

  // GET /workers/:id/probe: a worker proves its token here before it moves to this studio
  // (DECISIONS.md, the split: relocation by announcement, probe and fallback).
  .get('/workers/:id/probe', requireWorkerToken, (c) => {
    telemetry.trace('workers', 'worker probed this studio', { workerId: c.get('workerId') })
    return c.json({ workerId: c.get('workerId') })
  })

  // GET /workers/:id/connect — worker token, hands off to the DO singleton.
  // Heartbeats, claims, completions (JSON), failures, logs all flow over
  // the resulting WebSocket session.  The legacy /heartbeat, /claim,
  // /complete-json, /fail, /logs HTTP routes are deleted.
  .get('/workers/:id/connect', requireWorkerToken, async (c) => {
    if (c.req.header('Upgrade') !== 'websocket') {
      return c.json({ error: 'expected websocket upgrade' }, 400)
    }
    const workerId = c.get('workerId')
    return forwardConnect(c.env.WORKER_CONNECTIONS, c.req.raw, workerId)
  })
