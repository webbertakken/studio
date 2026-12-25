import { createHash, randomBytes, randomUUID } from 'node:crypto'
import { OWNER_EMAIL, type StudioWorker } from './studioWorker'

/** The path every studio worker speaks to. */
export const WORKER_WIRE = '/graphics/api'

export type WorkerCredentials = { readonly workerId: string; readonly authToken: string }

/** Registers a studio worker as an install does, lets it join as the owner, and reads its credentials. */
export const registeredWorker = async (
  studio: StudioWorker,
  machineName: string,
): Promise<WorkerCredentials> => {
  const secret = randomBytes(32).toString('hex')
  const request = await studio.request(`${WORKER_WIRE}/workers/register-request`, {
    method: 'POST',
    body: JSON.stringify({
      installId: randomUUID(),
      registrationSecretHash: createHash('sha256').update(secret).digest('hex'),
      label: machineName,
      userAgent: 'studio-worker-test',
      capabilities: {
        machineName,
        username: machineName,
        agentVersion: '0.0.0',
        engine: 'fake',
        vramTotalGb: 8,
        vramThresholdGb: 8,
        autoEnabled: true,
        autoStart: true,
        supportedModels: [],
      },
    }),
  })
  if (!request.ok) throw new Error(`${machineName} may not ask to join: ${request.status}`)
  const { requestId } = await request.json<{ requestId: string }>()
  const cookie = await studio.signIn(OWNER_EMAIL)
  await studio.request(`/api/v1/generation/workers/pending/${requestId}/approve`, {
    method: 'POST',
    cookie,
    body: '{}',
  })
  const poll = await studio.request(`${WORKER_WIRE}/workers/register-requests/${requestId}`, {
    headers: { authorization: `Bearer ${secret}` },
  })
  return poll.json<WorkerCredentials>()
}
