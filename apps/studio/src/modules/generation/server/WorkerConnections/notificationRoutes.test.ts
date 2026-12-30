import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { installTelemetrySink, type TelemetrySinkHandle } from '../../../../test/telemetrySink'
import { notificationRoutes, type NotifiedOrchestrator } from './notificationRoutes'

const orchestrator = () => ({
  notifyJobCreated: vi.fn<NotifiedOrchestrator['notifyJobCreated']>(async () => {}),
  notifyJobCompleted: vi.fn<NotifiedOrchestrator['notifyJobCompleted']>(async () => {}),
  liveWorkers: vi.fn<NotifiedOrchestrator['liveWorkers']>(() => []),
  disconnectWorker: vi.fn<NotifiedOrchestrator['disconnectWorker']>(async () => {}),
  setWorkerPaused: vi.fn<NotifiedOrchestrator['setWorkerPaused']>(async () => {}),
})

const send = (
  routes: ReturnType<typeof notificationRoutes>,
  method: string,
  path: string,
  body?: unknown,
) =>
  routes.fetch(
    new Request(`https://do${path}`, {
      method,
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    }),
  )

let sink: TelemetrySinkHandle

beforeEach(() => {
  sink = installTelemetrySink()
})

afterEach(() => sink.uninstall())

describe('notificationRoutes', () => {
  it('hands each notification to the orchestrator', async () => {
    const notified = orchestrator()
    const routes = notificationRoutes(notified)
    const job = {
      jobId: 'j1',
      gameId: 'adhoc',
      model: 'flux',
      vramGbEstimate: 12,
      kind: 'image',
      modelSource: null,
    }

    const completed = { workerId: 'w1', jobId: 'j0', gameId: 'adhoc' }

    const answers = [
      await send(routes, 'POST', '/notify-job-created', job),
      await send(routes, 'POST', '/notify-job-completed', completed),
      await send(routes, 'POST', '/notify-worker-deleted', { workerId: 'w2' }),
      await send(routes, 'POST', '/notify-worker-paused', { workerId: 'w3', paused: true }),
      await send(routes, 'POST', '/notify-worker-paused', { workerId: 'w4' }),
    ]

    expect(answers.map((answer) => answer.status)).toStrictEqual([204, 204, 204, 204, 204])
    expect(notified.notifyJobCreated).toHaveBeenCalledWith(job)
    expect(notified.notifyJobCompleted).toHaveBeenCalledWith(completed)
    expect(notified.disconnectWorker).toHaveBeenCalledWith('w2')
    expect(notified.setWorkerPaused.mock.calls).toStrictEqual([
      ['w3', true],
      ['w4', false],
    ])
  })

  it('reports the live workers', async () => {
    const notified = orchestrator()
    const live = [{ workerId: 'w1' }] as unknown as ReturnType<NotifiedOrchestrator['liveWorkers']>
    notified.liveWorkers.mockReturnValue(live)

    const response = await send(notificationRoutes(notified), 'GET', '/live-workers')

    expect(await response.json()).toStrictEqual({ workers: live })
  })

  it('refuses a notification that does not read, as an incident', async () => {
    const notified = orchestrator()

    const response = await send(notificationRoutes(notified), 'POST', '/notify-worker-deleted', {})

    expect(response.status).toBe(400)
    expect(notified.disconnectWorker).not.toHaveBeenCalled()
    expect(sink.entries.map((entry) => [entry.channel, entry.message])).toStrictEqual([
      ['incident', 'A notification does not read'],
    ])
  })

  it.each([
    ['GET', '/notify-job-created'],
    ['POST', '/live-workers'],
    ['POST', '/unknown'],
    ['POST', '/notify-job-created/extra'],
  ])('answers %s %s not found', async (method, path) => {
    const response = await send(notificationRoutes(orchestrator()), method, path)

    expect(response.status).toBe(404)
    expect(await response.text()).toBe('not found')
  })
})
