// The app store (connected-apps.md, App store): the owner allows a person an approved app, and each person installs
// it themselves. The navigation lists the apps a person installed, and an app's handed tokens work only for them; the
// owner installs any approved app without an allowance. Every change is in the team's audit log.
import { and, eq, isNotNull } from 'drizzle-orm'
import { user } from '../../../server/auth/schema'
import type { Database } from '../../../server/db/database'
import type { Role } from '../../../shared/roles'
import { telemetry } from '../../../shared/telemetry'
import { recordAudit } from '../../team/server/team'
import { appMember, connectedApp } from './schema'

export type InstallRefusal =
  | { readonly code: 'app_not_found'; readonly message: string }
  | { readonly code: 'member_not_found'; readonly message: string }
  | { readonly code: 'app_not_allowed'; readonly message: string }

export type InstallOutcome =
  | { readonly ok: true }
  | { readonly ok: false; readonly refusal: InstallRefusal }

/** A person as the store sees them: who they are, and whether they own the studio. */
export type StorePerson = { readonly id: string; readonly role: Role }

const OK: InstallOutcome = { ok: true }

const appNotFound = (id: string): InstallOutcome => ({
  ok: false,
  refusal: { code: 'app_not_found', message: `No approved app ${id}` },
})

const isApproved = async (db: Database, appId: string): Promise<boolean> => {
  const row = await db
    .select({ status: connectedApp.status })
    .from(connectedApp)
    .where(eq(connectedApp.id, appId))
    .get()
  return row?.status === 'approved'
}

const placeOf = (db: Database, appId: string, memberId: string) =>
  db
    .select({ installedAt: appMember.installedAt })
    .from(appMember)
    .where(and(eq(appMember.appId, appId), eq(appMember.memberId, memberId)))
    .get()

/** The owner allows `memberId` app `appId`; allowing them again changes nothing. */
export const allowMember = async (
  db: Database,
  input: { readonly appId: string; readonly memberId: string; readonly actorId: string },
  now: Date,
): Promise<InstallOutcome> => {
  if (!(await isApproved(db, input.appId))) return appNotFound(input.appId)
  const member = await db
    .select({ id: user.id })
    .from(user)
    .where(eq(user.id, input.memberId))
    .get()
  if (!member)
    return {
      ok: false,
      refusal: { code: 'member_not_found', message: `No member ${input.memberId}` },
    }
  await db
    .insert(appMember)
    .values({
      appId: input.appId,
      memberId: input.memberId,
      allowedBy: input.actorId,
      allowedAt: now,
    })
    .onConflictDoNothing()
  await recordAudit(
    db,
    {
      action: 'app.member_allowed',
      actorId: input.actorId,
      subjectId: input.appId,
      detail: { memberId: input.memberId },
    },
    now,
  )
  telemetry.trace('apps', 'app member allowed', { appId: input.appId, memberId: input.memberId })
  return OK
}

/** The owner withdraws `memberId`'s allowance of app `appId`; their install goes with it. */
export const withdrawMember = async (
  db: Database,
  input: { readonly appId: string; readonly memberId: string; readonly actorId: string },
  now: Date,
): Promise<InstallOutcome> => {
  const app = await db
    .select({ id: connectedApp.id })
    .from(connectedApp)
    .where(eq(connectedApp.id, input.appId))
    .get()
  if (!app) return appNotFound(input.appId)
  await db
    .delete(appMember)
    .where(and(eq(appMember.appId, input.appId), eq(appMember.memberId, input.memberId)))
  await recordAudit(
    db,
    {
      action: 'app.member_withdrawn',
      actorId: input.actorId,
      subjectId: input.appId,
      detail: { memberId: input.memberId },
    },
    now,
  )
  telemetry.trace('apps', 'app member withdrawn', { appId: input.appId, memberId: input.memberId })
  return OK
}

/** `person` installs approved app `appId`: allowed by the owner, or the owner themselves. */
export const installApp = async (
  db: Database,
  input: { readonly appId: string; readonly person: StorePerson },
  now: Date,
): Promise<InstallOutcome> => {
  const { appId, person } = input
  if (!(await isApproved(db, appId))) return appNotFound(appId)
  const place = await placeOf(db, appId, person.id)
  if (!place && person.role !== 'owner') {
    telemetry.trace('apps', 'app install refused', { appId, memberId: person.id })
    return {
      ok: false,
      refusal: { code: 'app_not_allowed', message: `The owner has not offered you ${appId} yet` },
    }
  }
  await db
    .insert(appMember)
    .values({ appId, memberId: person.id, allowedBy: person.id, allowedAt: now, installedAt: now })
    .onConflictDoUpdate({
      target: [appMember.appId, appMember.memberId],
      set: { installedAt: now },
    })
  await recordAudit(
    db,
    { action: 'app.installed', actorId: person.id, subjectId: appId, detail: {} },
    now,
  )
  telemetry.trace('apps', 'app installed', { appId, memberId: person.id })
  return OK
}

/** `memberId` removes app `appId` from their navigation; the owner's allowance stays. */
export const uninstallApp = async (
  db: Database,
  input: { readonly appId: string; readonly memberId: string },
  now: Date,
): Promise<InstallOutcome> => {
  await db
    .update(appMember)
    .set({ installedAt: null })
    .where(and(eq(appMember.appId, input.appId), eq(appMember.memberId, input.memberId)))
  await recordAudit(
    db,
    { action: 'app.uninstalled', actorId: input.memberId, subjectId: input.appId, detail: {} },
    now,
  )
  telemetry.trace('apps', 'app uninstalled', { appId: input.appId, memberId: input.memberId })
  return OK
}

/** A person's place in an app: who allowed them (themselves: the owner, who needs no allowance), and installed. */
export type AppPerson = {
  readonly memberId: string
  readonly allowedBy: string
  readonly installed: boolean
}

/** Each app's people, by app: who may install it, and who did. */
export const appPeople = async (
  db: Database,
): Promise<ReadonlyMap<string, ReadonlyArray<AppPerson>>> => {
  const rows = await db
    .select({
      appId: appMember.appId,
      memberId: appMember.memberId,
      allowedBy: appMember.allowedBy,
      installedAt: appMember.installedAt,
    })
    .from(appMember)
    .all()
  const people = new Map<string, AppPerson[]>()
  for (const row of rows) {
    const list = people.get(row.appId) ?? []
    list.push({
      memberId: row.memberId,
      allowedBy: row.allowedBy,
      installed: row.installedAt !== null,
    })
    people.set(row.appId, list)
  }
  return people
}

/** Whether `memberId` installed app `appId`. */
export const hasInstalled = async (
  db: Database,
  appId: string,
  memberId: string,
): Promise<boolean> =>
  (await db
    .select({ appId: appMember.appId })
    .from(appMember)
    .where(
      and(
        eq(appMember.appId, appId),
        eq(appMember.memberId, memberId),
        isNotNull(appMember.installedAt),
      ),
    )
    .get()) !== undefined
