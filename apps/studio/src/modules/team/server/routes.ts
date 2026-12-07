import { eq } from 'drizzle-orm'
// The team's routes (public-api.md, Me, Members, Invites, Invite link).
import { Hono } from 'hono'
import { z } from 'zod'
import { user } from '../../../server/auth/schema'
import { type CallerContext, requireCaller, requireScope } from '../../../server/caller'
import { database } from '../../../server/db/database'
import { refuse } from '../../../server/errors'
import { roles } from '../../../shared/roles'
import type { Me, Page } from '../../../shared/team'
import {
  changeRole,
  createInvite,
  greetInvite,
  listMembers,
  listOpenInvites,
  type Outcome,
  removeMember,
  revokeInvite,
  type TeamRefusal,
} from './team'

const roleChange = z.object({ role: z.enum(roles) })
const newInvite = z.object({ email: z.email().max(254), role: z.enum(roles) })

const refusals: Record<TeamRefusal, () => never> = {
  last_owner: () => refuse(409, 'last_owner', 'The studio needs at least one owner'),
  already_member: () => refuse(409, 'already_member', 'That person is already a member'),
  member_not_found: () => refuse(404, 'member_not_found', 'No such member'),
  invite_not_found: () => refuse(404, 'invite_not_found', 'No such open invite'),
}

const settle = <Value>(outcome: Outcome<Value>): Value =>
  outcome.ok ? outcome.value : refusals[outcome.refusal]()

const parseBody = async <Schema extends z.ZodType>(
  request: Request,
  schema: Schema,
): Promise<z.infer<Schema>> => {
  const parsed = schema.safeParse(await request.json().catch(() => undefined))
  if (parsed.success) return parsed.data
  return refuse(400, 'bad_request', z.prettifyError(parsed.error))
}

/** A small team fits one page; the cursor stays for when it does not (public-api.md, Shape). */
const onePage = <Item>(items: ReadonlyArray<Item>): Page<Item> => ({ items, nextCursor: null })

const originOf = (env: CallerContext['Bindings']): string =>
  env.STUDIO_ORIGIN ?? refuse(503, 'not_configured', 'STUDIO_ORIGIN is not configured')

export const teamRoutes = new Hono<CallerContext>()
  .get('/me', async (context) => {
    const caller = requireCaller(context.get('caller'))
    const row = await database(context.env.STUDIO_DB)
      .select({ id: user.id, name: user.name, email: user.email, image: user.image })
      .from(user)
      .where(eq(user.id, caller.userId))
      .get()
    if (!row) return refuse(401, 'signed_out', 'Sign in first')
    return context.json({ ...row, role: caller.role } satisfies Me)
  })
  .get('/members', async (context) => {
    requireScope(context.get('caller'), 'team:read')
    return context.json(onePage(await listMembers(database(context.env.STUDIO_DB))))
  })
  .patch('/members/:id', async (context) => {
    const caller = requireScope(context.get('caller'), 'team:write')
    const { role } = await parseBody(context.req.raw, roleChange)
    const db = database(context.env.STUDIO_DB)
    settle(
      await changeRole(
        db,
        { actorId: caller.userId, memberId: context.req.param('id'), role },
        new Date(),
      ),
    )
    return context.json({ role })
  })
  .delete('/members/:id', async (context) => {
    const caller = requireScope(context.get('caller'), 'team:write')
    const db = database(context.env.STUDIO_DB)
    settle(
      await removeMember(
        db,
        { actorId: caller.userId, memberId: context.req.param('id') },
        new Date(),
      ),
    )
    return context.body(null, 204)
  })
  .get('/invites', async (context) => {
    requireScope(context.get('caller'), 'team:read')
    return context.json(onePage(await listOpenInvites(database(context.env.STUDIO_DB), new Date())))
  })
  .post('/invites', async (context) => {
    const caller = requireScope(context.get('caller'), 'team:write')
    const { email, role } = await parseBody(context.req.raw, newInvite)
    const db = database(context.env.STUDIO_DB)
    const created = settle(
      await createInvite(
        db,
        { actorId: caller.userId, email, role, origin: originOf(context.env) },
        new Date(),
      ),
    )
    return context.json(created, 201)
  })
  .delete('/invites/:id', async (context) => {
    const caller = requireScope(context.get('caller'), 'team:write')
    const db = database(context.env.STUDIO_DB)
    settle(
      await revokeInvite(
        db,
        { actorId: caller.userId, inviteId: context.req.param('id') },
        new Date(),
      ),
    )
    return context.body(null, 204)
  })
  .get('/invites/by-token/:token', async (context) => {
    const greeting = await greetInvite(
      database(context.env.STUDIO_DB),
      context.req.param('token'),
      new Date(),
    )
    return greeting ? context.json(greeting) : refuse(404, 'invite_not_found', 'No such invite')
  })
