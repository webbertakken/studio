// The team's records (team.md): admission, members, invites and the audit log.
import { and, count, eq, gt, isNull } from 'drizzle-orm'
import { session, user } from '../../../server/auth/schema'
import type { Database } from '../../../server/db/database'
import type { Role } from '../../../shared/roles'
import {
  type CreatedInvite,
  INVITE_LIFETIME_MS,
  type InviteGreeting,
  type InviteState,
  type Member,
  type OpenInvite,
  personName,
} from '../../../shared/team'
import { telemetry } from '../../../shared/telemetry'
import { type Admission, decideAdmission, normaliseEmail } from './admission'
import { type AuditAction, auditEntry, invite } from './schema'
import { hashInviteToken, newInviteToken } from './tokens'

type Person = { readonly email: string; readonly emailVerified: boolean; readonly userId?: string }

export type TeamRefusal = 'last_owner' | 'already_member' | 'member_not_found' | 'invite_not_found'

export type Outcome<Value> =
  | { readonly ok: true; readonly value: Value }
  | { readonly ok: false; readonly refusal: TeamRefusal }

const refused = (refusal: TeamRefusal): Outcome<never> => ({ ok: false, refusal })
const done = <Value>(value: Value): Outcome<Value> => ({ ok: true, value })

export const recordAudit = async (
  db: Database,
  entry: {
    action: AuditAction
    actorId: string | null
    subjectId: string
    detail: Record<string, string>
  },
  now: Date,
) => {
  await db.insert(auditEntry).values({ id: crypto.randomUUID(), ...entry, createdAt: now })
}

const openInviteFor = (db: Database, email: string, now: Date) =>
  db
    .select({ id: invite.id, role: invite.role })
    .from(invite)
    .where(
      and(
        eq(invite.email, email),
        isNull(invite.usedAt),
        isNull(invite.revokedAt),
        gt(invite.expiresAt, now),
      ),
    )
    .get()

const countOwners = async (db: Database): Promise<number> =>
  (await db.select({ owners: count() }).from(user).where(eq(user.role, 'owner')).get())?.owners ?? 0

/** Decides whether a person may sign in (architecture.md, Admission); changes nothing. */
export const judgeAdmission = async (
  db: Database,
  person: Person,
  ownerEmail: string | undefined,
  now: Date,
): Promise<Admission> => {
  const email = normaliseEmail(person.email)
  // The owners are counted before the person's role is read: a role once set stays set, so two sign-ins of one person
  // at once never see an owner without seeing that the owner is them.
  const ownerCount = await countOwners(db)
  const known = person.userId
    ? await db.select({ role: user.role }).from(user).where(eq(user.id, person.userId)).get()
    : await db.select({ role: user.role }).from(user).where(eq(user.email, email)).get()
  return decideAdmission({
    email,
    emailVerified: person.emailVerified,
    role: known ? known.role : undefined,
    openInvite: await openInviteFor(db, email, now),
    ownerCount,
    ownerEmail,
  })
}

/**
 * Admits a person who is about to get a session: uses their invite, or makes them the first owner.
 * Answers the role they sign in with, or the reason they are refused.
 */
export const admit = async (
  db: Database,
  person: Person & { readonly userId: string },
  ownerEmail: string | undefined,
  now: Date,
): Promise<Admission> => {
  const admission = await judgeAdmission(db, person, ownerEmail, now)
  if (admission.kind === 'member' || admission.kind === 'refused') return admission
  if (admission.kind === 'invited') {
    const used = await db
      .update(invite)
      .set({ usedAt: now, usedBy: person.userId })
      .where(
        and(eq(invite.id, admission.inviteId), isNull(invite.usedAt), isNull(invite.revokedAt)),
      )
      .returning({ id: invite.id })
    if (used.length === 0) return { kind: 'refused', reason: 'not_invited' }
  }
  const role: Role = admission.kind === 'invited' ? admission.role : 'owner'
  await db.update(user).set({ role, updatedAt: now }).where(eq(user.id, person.userId))
  await recordAudit(
    db,
    {
      action: 'member.admitted',
      actorId: person.userId,
      subjectId: person.userId,
      detail: { role, by: admission.kind === 'invited' ? 'invite' : 'first_owner' },
    },
    now,
  )
  telemetry.trace('admission', 'member admitted', {
    userId: person.userId,
    role,
    by: admission.kind,
  })
  return admission
}

const memberColumns = {
  id: user.id,
  name: user.name,
  email: user.email,
  image: user.image,
  role: user.role,
  joinedAt: user.createdAt,
}

export const listMembers = async (db: Database): Promise<ReadonlyArray<Member>> => {
  const rows = await db.select(memberColumns).from(user).orderBy(user.email).all()
  return rows.flatMap((row) =>
    row.role ? [{ ...row, role: row.role, joinedAt: row.joinedAt.getTime() }] : [],
  )
}

/** Refuses a change that would leave the studio without an owner (team.md, Members). */
const leavesNoOwner = async (db: Database, memberId: string): Promise<boolean> => {
  const target = await db.select({ role: user.role }).from(user).where(eq(user.id, memberId)).get()
  return target?.role === 'owner' && (await countOwners(db)) <= 1
}

const findMember = (db: Database, memberId: string) =>
  db.select({ role: user.role }).from(user).where(eq(user.id, memberId)).get()

export const changeRole = async (
  db: Database,
  change: { actorId: string; memberId: string; role: Role },
  now: Date,
): Promise<Outcome<Role>> => {
  const target = await findMember(db, change.memberId)
  if (!target?.role) return refused('member_not_found')
  if (target.role === change.role) return done(change.role)
  if (change.role === 'member' && (await leavesNoOwner(db, change.memberId)))
    return refused('last_owner')
  await db
    .update(user)
    .set({ role: change.role, updatedAt: now })
    .where(eq(user.id, change.memberId))
  await recordAudit(
    db,
    {
      action: 'member.role_changed',
      actorId: change.actorId,
      subjectId: change.memberId,
      detail: { from: target.role, to: change.role },
    },
    now,
  )
  return done(change.role)
}

/** Signs the member out everywhere; their record and their work stay (team.md, Members). */
export const removeMember = async (
  db: Database,
  removal: { actorId: string; memberId: string },
  now: Date,
): Promise<Outcome<null>> => {
  const target = await findMember(db, removal.memberId)
  if (!target?.role) return refused('member_not_found')
  if (await leavesNoOwner(db, removal.memberId)) return refused('last_owner')
  await db.update(user).set({ role: null, updatedAt: now }).where(eq(user.id, removal.memberId))
  await db.delete(session).where(eq(session.userId, removal.memberId))
  await recordAudit(
    db,
    {
      action: 'member.removed',
      actorId: removal.actorId,
      subjectId: removal.memberId,
      detail: { role: target.role },
    },
    now,
  )
  return done(null)
}

/** What names the one who invited (`personName`). */
const inviter = { name: user.name, email: user.email }

const inviteColumns = {
  id: invite.id,
  email: invite.email,
  role: invite.role,
  inviter,
  expiresAt: invite.expiresAt,
}

const toOpenInvite = ({
  inviter: invitedBy,
  expiresAt,
  ...row
}: {
  id: string
  email: string
  role: Role
  inviter: { name: string; email: string }
  expiresAt: Date
}): OpenInvite => ({
  ...row,
  invitedBy: personName(invitedBy),
  expiresAt: expiresAt.getTime(),
})

export const listOpenInvites = async (
  db: Database,
  now: Date,
): Promise<ReadonlyArray<OpenInvite>> => {
  const rows = await db
    .select(inviteColumns)
    .from(invite)
    .innerJoin(user, eq(user.id, invite.invitedBy))
    .where(and(isNull(invite.usedAt), isNull(invite.revokedAt), gt(invite.expiresAt, now)))
    .orderBy(invite.email)
    .all()
  return rows.map(toOpenInvite)
}

/** Invites an e-mail; an open invite for it is replaced, a member is refused (team.md, Members). */
export const createInvite = async (
  db: Database,
  request: { actorId: string; email: string; role: Role; origin: string },
  now: Date,
): Promise<Outcome<CreatedInvite>> => {
  const email = normaliseEmail(request.email)
  const existing = await db
    .select({ role: user.role })
    .from(user)
    .where(eq(user.email, email))
    .get()
  if (existing?.role) return refused('already_member')
  await db
    .update(invite)
    .set({ revokedAt: now })
    .where(and(eq(invite.email, email), isNull(invite.usedAt), isNull(invite.revokedAt)))
  const token = newInviteToken()
  const id = crypto.randomUUID()
  const expiresAt = new Date(now.getTime() + INVITE_LIFETIME_MS)
  await db.insert(invite).values({
    id,
    email,
    role: request.role,
    tokenHash: await hashInviteToken(token),
    invitedBy: request.actorId,
    createdAt: now,
    expiresAt,
  })
  await recordAudit(
    db,
    {
      action: 'invite.created',
      actorId: request.actorId,
      subjectId: id,
      detail: { email, role: request.role },
    },
    now,
  )
  const invitedBy = await db.select(inviter).from(user).where(eq(user.id, request.actorId)).get()
  return done({
    invite: {
      id,
      email,
      role: request.role,
      invitedBy: invitedBy ? personName(invitedBy) : '',
      expiresAt: expiresAt.getTime(),
    },
    link: `${request.origin}/invite/${token}`,
  })
}

export const revokeInvite = async (
  db: Database,
  revocation: { actorId: string; inviteId: string },
  now: Date,
): Promise<Outcome<null>> => {
  const revoked = await db
    .update(invite)
    .set({ revokedAt: now })
    .where(and(eq(invite.id, revocation.inviteId), isNull(invite.usedAt), isNull(invite.revokedAt)))
    .returning({ email: invite.email })
  const [first] = revoked
  if (!first) return refused('invite_not_found')
  await recordAudit(
    db,
    {
      action: 'invite.revoked',
      actorId: revocation.actorId,
      subjectId: revocation.inviteId,
      detail: { email: first.email },
    },
    now,
  )
  return done(null)
}

const inviteState = (
  row: { usedAt: Date | null; revokedAt: Date | null; expiresAt: Date },
  now: Date,
): InviteState => {
  if (row.usedAt) return 'used'
  if (row.revokedAt) return 'revoked'
  if (row.expiresAt.getTime() <= now.getTime()) return 'expired'
  return 'open'
}

/** What an invite link greets with; anyone holding the link may read it. */
export const greetInvite = async (
  db: Database,
  token: string,
  now: Date,
): Promise<InviteGreeting | undefined> => {
  const row = await db
    .select({
      email: invite.email,
      inviter,
      usedAt: invite.usedAt,
      revokedAt: invite.revokedAt,
      expiresAt: invite.expiresAt,
    })
    .from(invite)
    .innerJoin(user, eq(user.id, invite.invitedBy))
    .where(eq(invite.tokenHash, await hashInviteToken(token)))
    .get()
  return row
    ? { email: row.email, invitedBy: personName(row.inviter), state: inviteState(row, now) }
    : undefined
}
