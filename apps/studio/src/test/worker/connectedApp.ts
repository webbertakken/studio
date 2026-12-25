import { issueAppToken } from '../../server/auth/appTokens'
import { authSecret } from '../../server/auth/authServer'
import type { Scope } from '../../shared/scopes'
import { type StudioWorker, TEST_ORIGIN } from './studioWorker'

/** Approves an app with `scopes`, installs it for a member, and answers the header it calls with for them. */
export const connectedApp = async (
  worker: StudioWorker,
  {
    id,
    memberId,
    scopes,
  }: { readonly id: string; readonly memberId: string; readonly scopes: ReadonlyArray<Scope> },
): Promise<{ readonly headers: { readonly authorization: string } }> => {
  const run = (sql: string, ...values: unknown[]) =>
    worker.env.STUDIO_DB.prepare(sql)
      .bind(...values)
      .run()
  await run(
    `INSERT INTO connectedApp (id, origin, manifest, status, approvedScopes, addedBy, addedAt, readAt)
     VALUES (?, ?, '{}', 'approved', ?, ?, 0, 0)`,
    id,
    `https://${id}.example`,
    JSON.stringify(scopes),
    memberId,
  )
  await run(
    'INSERT INTO appMember (appId, memberId, allowedBy, allowedAt, installedAt) VALUES (?, ?, ?, 0, 1)',
    id,
    memberId,
    memberId,
  )
  const { token } = await issueAppToken(
    { rootSecret: authSecret(worker.env), issuer: TEST_ORIGIN },
    { appId: id, memberId, scopes: [...scopes] },
    new Date(),
  )
  return { headers: { authorization: `Bearer ${token}` } }
}
