import { eq } from 'drizzle-orm'
// The connected apps' routes (connected-apps.md, Registration; public-api.md, Apps): members read the
// approved apps for the shell; the owner adds, approves, re-reads, disables and removes them.
import { Hono } from 'hono'
import { z } from 'zod'
import { issueAppToken } from '../../../server/auth/appTokens'
import { authSecret } from '../../../server/auth/authServer'
import { user } from '../../../server/auth/schema'
import { type CallerContext, requireCaller, requireScope } from '../../../server/caller'
import { database } from '../../../server/db/database'
import { refuse } from '../../../server/errors'
import { strangerText } from '../../../server/shared/strangerBody'
import { isPrivateAssetKey } from '../../../server/storage/privateAssets'
import { sessionScopes } from '../../../shared/scopes'
import {
  addApp,
  type AppOutcome,
  approveApp,
  listApps,
  removeApp,
  rereadApp,
  rotateAppSecret,
  serverTokenSubject,
  setAppEnabled,
} from './apps'
import {
  type DeliveryOutcome,
  type DeliveryWorld,
  deliveriesOf,
  sendAgain,
  sendAsset,
} from './deliveries'
import {
  allowMember,
  hasInstalled,
  type InstallOutcome,
  installApp,
  uninstallApp,
  withdrawMember,
} from './installs'
import { connectedApp } from './schema'

const newApp = z.object({ origin: z.string().max(200) })
const newDelivery = z.object({ asset: z.string().max(260) })
const enabledChange = z.object({ enabled: z.boolean() })

const parseBody = async <Schema extends z.ZodType>(
  request: Request,
  schema: Schema,
): Promise<z.infer<Schema>> => {
  const parsed = schema.safeParse(await request.json().catch(() => undefined))
  if (parsed.success) return parsed.data
  return refuse(400, 'bad_request', z.prettifyError(parsed.error))
}

/** The value, or the refusal as the API answers it; an invalid manifest names every error. */
const settle = <Value>(outcome: AppOutcome<Value>): Value => {
  if (outcome.ok) return outcome.value
  const { refusal } = outcome
  if (refusal.code === 'invalid_manifest')
    return refuse(422, 'invalid_manifest', refusal.errors.join('\n'))
  if (refusal.code === 'app_not_found') return refuse(404, refusal.code, refusal.message)
  if (refusal.code === 'app_exists') return refuse(409, refusal.code, refusal.message)
  return refuse(400, refusal.code, refusal.message)
}

const settleInstall = (outcome: InstallOutcome): void => {
  if (outcome.ok) return
  const { code, message } = outcome.refusal
  if (code === 'app_not_allowed') refuse(403, code, message)
  refuse(404, code, message)
}

export const deliveryWorld = (env: CallerContext['Bindings']): DeliveryWorld => ({
  db: database(env.STUDIO_DB),
  bucket: env.STUDIO_ASSETS,
  studioOrigin:
    env.STUDIO_ORIGIN ?? refuse(503, 'not_configured', 'STUDIO_ORIGIN is not configured'),
  rootSecret: authSecret(env),
  fetcher: (input, init) => fetch(input, init),
  now: () => new Date(),
})

const settleDelivery = <Value>(outcome: DeliveryOutcome<Value>): Value => {
  if (outcome.ok) return outcome.value
  const status =
    outcome.refusal === 'bad_asset' || outcome.refusal === 'kind_not_accepted' ? 400 : 404
  return refuse(status, outcome.refusal, outcome.message)
}

export const appRoutes = new Hono<CallerContext>()
  .post('/apps/:id/destinations/:destinationId/deliveries', async (context) => {
    const caller = requireScope(context.get('caller'), 'assets:deliver')
    const { asset } = await parseBody(context.req.raw, newDelivery)
    if (isPrivateAssetKey(asset)) return refuse(404, 'asset_not_found', `No asset ${asset}`)
    const delivery = settleDelivery(
      await sendAsset(deliveryWorld(context.env), {
        appId: context.req.param('id'),
        destinationId: context.req.param('destinationId'),
        asset,
        actorId: caller.userId,
      }),
    )
    return context.json(delivery, 201)
  })
  .get('/deliveries', async (context) => {
    requireScope(context.get('caller'), 'assets:read')
    const asset =
      context.req.query('asset') ?? refuse(400, 'bad_request', 'Name the asset: ?asset=')
    const items = await deliveriesOf(database(context.env.STUDIO_DB), asset)
    return context.json({ items, nextCursor: null })
  })
  .post('/deliveries/:id/send-again', async (context) => {
    requireScope(context.get('caller'), 'assets:deliver')
    return context.json(
      settleDelivery(await sendAgain(deliveryWorld(context.env), context.req.param('id'))),
    )
  })
  .get('/apps', async (context) => {
    const caller = requireCaller(context.get('caller'))
    const items = await listApps(database(context.env.STUDIO_DB), {
      id: caller.userId,
      role: caller.scopes.has('team:write') ? 'owner' : 'member',
    })
    return context.json({ items, nextCursor: null })
  })
  // The app store (connected-apps.md, App store): a person in the studio installs an app the owner allowed them.
  .post('/apps/:id/install', async (context) => {
    const caller = requireCaller(context.get('caller'))
    if (caller.kind !== 'member')
      return refuse(403, 'forbidden', 'Only a person in the studio installs an app')
    settleInstall(
      await installApp(
        database(context.env.STUDIO_DB),
        { appId: context.req.param('id'), person: { id: caller.userId, role: caller.role } },
        new Date(),
      ),
    )
    return context.json({ installed: true })
  })
  .delete('/apps/:id/install', async (context) => {
    const caller = requireCaller(context.get('caller'))
    if (caller.kind !== 'member')
      return refuse(403, 'forbidden', 'Only a person in the studio removes an app')
    settleInstall(
      await uninstallApp(
        database(context.env.STUDIO_DB),
        { appId: context.req.param('id'), memberId: caller.userId },
        new Date(),
      ),
    )
    return context.json({ installed: false })
  })
  .put('/apps/:id/members/:memberId', async (context) => {
    const caller = requireScope(context.get('caller'), 'team:write')
    settleInstall(
      await allowMember(
        database(context.env.STUDIO_DB),
        {
          appId: context.req.param('id'),
          memberId: context.req.param('memberId'),
          actorId: caller.userId,
        },
        new Date(),
      ),
    )
    return context.json({ allowed: true })
  })
  .delete('/apps/:id/members/:memberId', async (context) => {
    const caller = requireScope(context.get('caller'), 'team:write')
    settleInstall(
      await withdrawMember(
        database(context.env.STUDIO_DB),
        {
          appId: context.req.param('id'),
          memberId: context.req.param('memberId'),
          actorId: caller.userId,
        },
        new Date(),
      ),
    )
    return context.json({ allowed: false })
  })
  .post('/apps', async (context) => {
    const caller = requireScope(context.get('caller'), 'team:write')
    const { origin } = await parseBody(context.req.raw, newApp)
    const app = settle(
      await addApp(
        database(context.env.STUDIO_DB),
        { origin, actorId: caller.userId, fetcher: (input, init) => fetch(input, init) },
        new Date(),
      ),
    )
    return context.json(app, 201)
  })
  // The session handoff (connected-apps.md): a member in the studio asks for a token the app acts
  // with for them, holding the scopes approved for the app that the member holds too.
  .post('/apps/:id/token', async (context) => {
    const caller = requireCaller(context.get('caller'))
    if (caller.kind !== 'member')
      return refuse(403, 'forbidden', 'Only a member in the studio hands a session to an app')
    const db = database(context.env.STUDIO_DB)
    const app = await db
      .select({ status: connectedApp.status, approvedScopes: connectedApp.approvedScopes })
      .from(connectedApp)
      .where(eq(connectedApp.id, context.req.param('id')))
      .get()
    if (app?.status !== 'approved') return refuse(404, 'app_not_found', 'No such approved app')
    const member = await db
      .select({ id: user.id, name: user.name })
      .from(user)
      .where(eq(user.id, caller.userId))
      .get()
    if (!member) return refuse(401, 'signed_out', 'Sign in first')
    if (caller.role !== 'owner' && !(await hasInstalled(db, context.req.param('id'), member.id)))
      return refuse(403, 'app_not_installed', 'Install the app first, under Apps')
    const held = sessionScopes(caller.role)
    const granted = app.approvedScopes.filter((scope) => held.has(scope))
    const issuer =
      context.env.STUDIO_ORIGIN ?? refuse(503, 'not_configured', 'STUDIO_ORIGIN is not configured')
    const { token, expiresAt } = await issueAppToken(
      { rootSecret: authSecret(context.env), issuer },
      { appId: context.req.param('id'), memberId: member.id, scopes: granted },
      new Date(),
    )
    return context.json({
      token,
      expiresAt,
      scopes: granted,
      member: { id: member.id, name: member.name, role: caller.role },
    })
  })
  // An app's own backend, signing its ask with the app's secret, gets a token for the work it does
  // without a member in the moment (connected-apps.md, Session handoff).
  .post('/apps/:id/server-token', async (context) => {
    const appId = context.req.param('id')
    const subject = await serverTokenSubject(
      database(context.env.STUDIO_DB),
      {
        id: appId,
        rootSecret: authSecret(context.env),
        signature: context.req.header('studio-signature') ?? '',
        body: await strangerText(context.req.raw),
      },
      new Date(),
    )
    if (!subject)
      return refuse(401, 'app_signature_invalid', 'No approved app signed this with its secret')
    const held = sessionScopes('member')
    const granted = subject.approvedScopes.filter((scope) => held.has(scope))
    const issuer =
      context.env.STUDIO_ORIGIN ?? refuse(503, 'not_configured', 'STUDIO_ORIGIN is not configured')
    const { token, expiresAt } = await issueAppToken(
      { rootSecret: authSecret(context.env), issuer },
      { appId, memberId: subject.memberId, scopes: granted },
      new Date(),
    )
    return context.json({
      token,
      expiresAt,
      scopes: granted,
      member: { id: subject.memberId, name: subject.memberName, role: 'member' },
    })
  })
  .post('/apps/:id/approve', async (context) => {
    const caller = requireScope(context.get('caller'), 'team:write')
    const approved = settle(
      await approveApp(
        database(context.env.STUDIO_DB),
        {
          id: context.req.param('id'),
          actorId: caller.userId,
          rootSecret: authSecret(context.env),
        },
        new Date(),
      ),
    )
    // The signing secret is shown this once; the studio keeps it sealed.
    return context.json(approved)
  })
  // A lost or leaked signing secret is replaced, shown once (connected-apps.md, Registration).
  .post('/apps/:id/secret', async (context) => {
    const caller = requireScope(context.get('caller'), 'team:write')
    return context.json(
      settle(
        await rotateAppSecret(
          database(context.env.STUDIO_DB),
          {
            id: context.req.param('id'),
            actorId: caller.userId,
            rootSecret: authSecret(context.env),
          },
          new Date(),
        ),
      ),
    )
  })
  .post('/apps/:id/reread', async (context) => {
    requireScope(context.get('caller'), 'team:write')
    return context.json(
      settle(
        await rereadApp(
          database(context.env.STUDIO_DB),
          { id: context.req.param('id'), fetcher: (input, init) => fetch(input, init) },
          new Date(),
        ),
      ),
    )
  })
  .patch('/apps/:id', async (context) => {
    const caller = requireScope(context.get('caller'), 'team:write')
    const { enabled } = await parseBody(context.req.raw, enabledChange)
    return context.json(
      settle(
        await setAppEnabled(
          database(context.env.STUDIO_DB),
          { id: context.req.param('id'), actorId: caller.userId, enabled },
          new Date(),
        ),
      ),
    )
  })
  .delete('/apps/:id', async (context) => {
    const caller = requireScope(context.get('caller'), 'team:write')
    settle(
      await removeApp(
        database(context.env.STUDIO_DB),
        { id: context.req.param('id'), actorId: caller.userId },
        new Date(),
      ),
    )
    return context.body(null, 204)
  })
