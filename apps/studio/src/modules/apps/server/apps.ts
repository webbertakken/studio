// The connected apps' records (connected-apps.md, Registration): add by origin, approve, disable,
// remove, re-read; every change in the team's audit log.
import { eq } from 'drizzle-orm'
import { user } from '../../../server/auth/schema'
import { open, seal } from '../../../server/crypto/seal'
import type { Database } from '../../../server/db/database'
import type { Scope } from '../../../shared/scopes'
import { telemetry } from '../../../shared/telemetry'
import { recordAudit } from '../../team/server/team'
import { signatureHolds } from './appSignature'
import { appPeople, type StorePerson } from './installs'
import { type AppManifest, isAppOrigin, MANIFEST_PATH, parseManifest } from './manifest'
import { type AppStatus, connectedApp } from './schema'

/** What a manifest read answered: the manifest, or every reason it could not be used. */
export type ManifestRead =
  | { readonly ok: true; readonly manifest: AppManifest }
  | { readonly ok: false; readonly errors: ReadonlyArray<string> }

const READ_TIMEOUT_MS = 10_000

/** Fetch and validate the manifest an app serves at its origin. */
export const readManifest = async (
  origin: string,
  fetcher: typeof fetch,
): Promise<ManifestRead> => {
  const url = `${origin}${MANIFEST_PATH}`
  let response: Response
  try {
    response = await fetcher(url, {
      headers: { accept: 'application/json' },
      redirect: 'error',
      signal: AbortSignal.timeout(READ_TIMEOUT_MS),
    })
  } catch (error) {
    telemetry.transient('apps', 'manifest could not be fetched', { origin, error })
    return { ok: false, errors: [`${url} could not be reached`] }
  }
  if (!response.ok) return { ok: false, errors: [`${url} answered ${response.status}`] }
  const body: unknown = await response.json().catch(() => undefined)
  if (body === undefined) return { ok: false, errors: [`${url} is not JSON`] }
  return parseManifest(body, origin)
}

/** An app as the studio shows it: its manifest, what the owner approved and what waits. */
export type AppView = {
  readonly id: string
  readonly name: string
  readonly origin: string
  readonly icon: string
  readonly status: AppStatus
  readonly entries: AppManifest['entries']
  readonly destinations: AppManifest['destinations']
  readonly approvedScopes: ReadonlyArray<Scope>
  /** Scopes the manifest asks for that the owner has not approved. */
  readonly pendingScopes: ReadonlyArray<Scope>
  readonly readAt: string
  readonly readErrors: ReadonlyArray<string> | null
  /** Whether the person reading installed it (connected-apps.md, App store). */
  readonly installed: boolean
  /** The people the owner allowed it, for the owner; null for everyone else. */
  readonly allowedMembers: ReadonlyArray<string> | null
}

type AppRow = typeof connectedApp.$inferSelect

const viewOf = (row: AppRow): AppView => ({
  id: row.id,
  name: row.manifest.name,
  origin: row.origin,
  icon: row.manifest.icon,
  status: row.status,
  entries: row.manifest.entries,
  destinations: row.manifest.destinations,
  approvedScopes: row.approvedScopes,
  pendingScopes: row.manifest.scopes.filter((scope) => !row.approvedScopes.includes(scope)),
  readAt: row.readAt.toISOString(),
  readErrors: row.readErrors,
  installed: false,
  allowedMembers: null,
})

export type AppRefusal =
  | { readonly code: 'bad_origin'; readonly message: string }
  | { readonly code: 'invalid_manifest'; readonly errors: ReadonlyArray<string> }
  | { readonly code: 'app_exists'; readonly message: string }
  | { readonly code: 'app_not_found'; readonly message: string }
  | { readonly code: 'not_approved'; readonly message: string }

export type AppOutcome<Value> =
  | { readonly ok: true; readonly value: Value }
  | { readonly ok: false; readonly refusal: AppRefusal }

const notFound = (id: string): AppOutcome<never> => ({
  ok: false,
  refusal: { code: 'app_not_found', message: `No app ${id}` },
})

const rowOf = (db: Database, id: string) =>
  db.select().from(connectedApp).where(eq(connectedApp.id, id)).get()

/**
 * The apps `viewer` sees (connected-apps.md, App store): every app, with the people it is allowed, for the owner; the
 * approved apps the owner allowed them, for everyone else. Each says whether `viewer` installed it.
 */
export const listApps = async (
  db: Database,
  viewer: StorePerson,
): Promise<ReadonlyArray<AppView>> => {
  const [rows, people] = await Promise.all([
    db.select().from(connectedApp).orderBy(connectedApp.id).all(),
    appPeople(db),
  ])
  const owner = viewer.role === 'owner'
  return rows.flatMap((row) => {
    const appPeopleOf = people.get(row.id) ?? []
    const mine = appPeopleOf.find((person) => person.memberId === viewer.id)
    if (!owner && (row.status !== 'approved' || mine === undefined)) return []
    return [
      {
        ...viewOf(row),
        installed: row.status === 'approved' && (mine?.installed ?? false),
        allowedMembers: owner
          ? appPeopleOf
              .filter((person) => person.allowedBy !== person.memberId)
              .map((person) => person.memberId)
          : null,
      },
    ]
  })
}

/** Add an app by its origin: its manifest is read and must be valid; it waits for approval. */
export const addApp = async (
  db: Database,
  input: { readonly origin: string; readonly actorId: string; readonly fetcher: typeof fetch },
  now: Date,
): Promise<AppOutcome<AppView>> => {
  const origin = input.origin.trim().replace(/\/+$/, '')
  if (!isAppOrigin(origin))
    return {
      ok: false,
      refusal: { code: 'bad_origin', message: 'An app origin is https (http only on loopback)' },
    }
  const read = await readManifest(origin, input.fetcher)
  if (!read.ok) return { ok: false, refusal: { code: 'invalid_manifest', errors: read.errors } }
  const { manifest } = read
  const taken = await db
    .select({ id: connectedApp.id, origin: connectedApp.origin })
    .from(connectedApp)
    .all()
  if (taken.some((row) => row.id === manifest.id || row.origin === origin))
    return {
      ok: false,
      refusal: {
        code: 'app_exists',
        message: `An app ${manifest.id} or at ${origin} is already added`,
      },
    }
  const row = {
    id: manifest.id,
    origin,
    manifest,
    status: 'pending' as const,
    approvedScopes: [],
    sealedSecret: null,
    addedBy: input.actorId,
    addedAt: now,
    approvedAt: null,
    readAt: now,
    readErrors: null,
  }
  await db.insert(connectedApp).values(row)
  await recordAudit(
    db,
    { action: 'app.added', actorId: input.actorId, subjectId: manifest.id, detail: { origin } },
    now,
  )
  telemetry.trace('apps', 'app added', { appId: manifest.id, origin })
  return { ok: true, value: viewOf(row) }
}

/** What an app's sealed delivery secret is sealed for. */
export const SECRET_PURPOSE = 'app-delivery-secret'

/** The bytes of a fresh delivery signing secret, as hex. */
const newSecret = (): string =>
  [...crypto.getRandomValues(new Uint8Array(32))]
    .map((byte) => byte.toString(16).padStart(2, '0'))
    .join('')

/**
 * Approve an app's manifest scopes and destinations: it becomes visible and gets a fresh delivery
 * signing secret, answered once and kept sealed.
 */
export const approveApp = async (
  db: Database,
  input: { readonly id: string; readonly actorId: string; readonly rootSecret: string },
  now: Date,
): Promise<AppOutcome<{ readonly app: AppView; readonly secret: string | null }>> => {
  const row = await rowOf(db, input.id)
  if (!row) return notFound(input.id)
  // An app approved before keeps its signing secret: approving new scopes never breaks its deliveries.
  const secret = row.sealedSecret === null ? newSecret() : null
  const approved = {
    ...row,
    status: 'approved' as const,
    approvedScopes: row.manifest.scopes,
    sealedSecret:
      secret === null ? row.sealedSecret : await seal(input.rootSecret, SECRET_PURPOSE, secret),
    approvedAt: now,
  }
  await db
    .update(connectedApp)
    .set({
      status: approved.status,
      approvedScopes: approved.approvedScopes,
      sealedSecret: approved.sealedSecret,
      approvedAt: now,
    })
    .where(eq(connectedApp.id, row.id))
  await recordAudit(
    db,
    {
      action: 'app.approved',
      actorId: input.actorId,
      subjectId: row.id,
      detail: { scopes: approved.approvedScopes.join(' ') },
    },
    now,
  )
  telemetry.trace('apps', 'app approved', { appId: row.id, scopes: approved.approvedScopes })
  return { ok: true, value: { app: viewOf(approved), secret } }
}

/** Who an app's backend acts for, and within which scopes (connected-apps.md, Session handoff). */
export type ServerTokenSubject = {
  readonly memberId: string
  readonly memberName: string
  readonly approvedScopes: ReadonlyArray<Scope>
}

/**
 * The subject of a server token: for an approved app whose signature over the ask holds, the studio's
 * owner, whose work the app's backend does. Null for anything else, so nothing tells an unknown app
 * from a wrong signature.
 */
export const serverTokenSubject = async (
  db: Database,
  input: {
    readonly id: string
    readonly rootSecret: string
    readonly signature: string
    readonly body: string
  },
  now: Date,
): Promise<ServerTokenSubject | null> => {
  const row = await rowOf(db, input.id)
  if (row?.status !== 'approved' || row.sealedSecret === null) {
    telemetry.trace('apps', 'server token refused', { appId: input.id, reason: 'app not approved' })
    return null
  }
  const secret = await open(input.rootSecret, SECRET_PURPOSE, row.sealedSecret)
  if (!(await signatureHolds(secret, input.signature, input.body, now))) {
    telemetry.trace('apps', 'server token refused', { appId: row.id, reason: 'signature' })
    return null
  }
  const owner = await db
    .select({ id: user.id, name: user.name })
    .from(user)
    .where(eq(user.role, 'owner'))
    .get()
  if (!owner) {
    telemetry.incident('apps', 'server token refused: the studio has no owner', { appId: row.id })
    return null
  }
  return { memberId: owner.id, memberName: owner.name, approvedScopes: row.approvedScopes }
}

/** A new signing secret for an approved app, shown once; the old one stops verifying at once. */
export const rotateAppSecret = async (
  db: Database,
  input: { readonly id: string; readonly actorId: string; readonly rootSecret: string },
  now: Date,
): Promise<AppOutcome<{ readonly secret: string }>> => {
  const row = await rowOf(db, input.id)
  if (!row) return notFound(input.id)
  if (row.sealedSecret === null)
    return {
      ok: false,
      refusal: { code: 'not_approved', message: `${row.id} has no secret until it is approved` },
    }
  const secret = newSecret()
  await db
    .update(connectedApp)
    .set({ sealedSecret: await seal(input.rootSecret, SECRET_PURPOSE, secret) })
    .where(eq(connectedApp.id, row.id))
  await recordAudit(
    db,
    { action: 'app.secret_rotated', actorId: input.actorId, subjectId: row.id, detail: {} },
    now,
  )
  telemetry.trace('apps', 'app secret rotated', { appId: row.id })
  return { ok: true, value: { secret } }
}

/** Disable an approved app (its entries disappear) or enable it again. */
export const setAppEnabled = async (
  db: Database,
  input: { readonly id: string; readonly actorId: string; readonly enabled: boolean },
  now: Date,
): Promise<AppOutcome<AppView>> => {
  const row = await rowOf(db, input.id)
  if (!row) return notFound(input.id)
  const status: AppStatus = input.enabled ? (row.sealedSecret ? 'approved' : 'pending') : 'disabled'
  await db.update(connectedApp).set({ status }).where(eq(connectedApp.id, row.id))
  await recordAudit(
    db,
    {
      action: input.enabled ? 'app.enabled' : 'app.disabled',
      actorId: input.actorId,
      subjectId: row.id,
      detail: {},
    },
    now,
  )
  return { ok: true, value: viewOf({ ...row, status }) }
}

export const removeApp = async (
  db: Database,
  input: { readonly id: string; readonly actorId: string },
  now: Date,
): Promise<AppOutcome<null>> => {
  const row = await rowOf(db, input.id)
  if (!row) return notFound(input.id)
  await db.delete(connectedApp).where(eq(connectedApp.id, row.id))
  await recordAudit(
    db,
    {
      action: 'app.removed',
      actorId: input.actorId,
      subjectId: row.id,
      detail: { origin: row.origin },
    },
    now,
  )
  return { ok: true, value: null }
}

/**
 * Read an app's manifest again. A valid one replaces the stored manifest; scopes it newly asks for
 * wait for the owner's approval (`pendingScopes`). An invalid one is recorded and the last good
 * manifest stays.
 */
export const rereadApp = async (
  db: Database,
  input: { readonly id: string; readonly fetcher: typeof fetch },
  now: Date,
): Promise<AppOutcome<AppView>> => {
  const row = await rowOf(db, input.id)
  if (!row) return notFound(input.id)
  const read = await readManifest(row.origin, input.fetcher)
  const next: AppRow =
    read.ok && read.manifest.id === row.id
      ? {
          ...row,
          manifest: read.manifest,
          approvedScopes: row.approvedScopes.filter((scope) =>
            read.manifest.scopes.includes(scope),
          ),
          readAt: now,
          readErrors: null,
        }
      : {
          ...row,
          readAt: now,
          readErrors: read.ok
            ? [`id: the app at ${row.origin} now calls itself ${read.manifest.id}`]
            : read.errors,
        }
  await db
    .update(connectedApp)
    .set({
      manifest: next.manifest,
      approvedScopes: next.approvedScopes,
      readAt: now,
      readErrors: next.readErrors,
    })
    .where(eq(connectedApp.id, row.id))
  if (next.readErrors)
    telemetry.degraded('apps', 'manifest re-read failed; the last good one stays', {
      appId: row.id,
      errors: next.readErrors,
    })
  return { ok: true, value: viewOf(next) }
}

/** The hourly re-read (connected-apps.md, Registration): every app's manifest, one after another. */
export const rereadEveryApp = async (
  db: Database,
  fetcher: typeof fetch,
  now: Date,
): Promise<{ readonly read: number; readonly failed: number }> => {
  const rows = await db.select({ id: connectedApp.id }).from(connectedApp).all()
  let failed = 0
  for (const row of rows) {
    const outcome = await rereadApp(db, { id: row.id, fetcher }, now)
    if (!outcome.ok || outcome.value.readErrors) failed += 1
  }
  return { read: rows.length, failed }
}
