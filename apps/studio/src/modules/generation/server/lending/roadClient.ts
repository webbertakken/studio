/** What the routes ask of a road (worker-pool.md, Lending). */
import { telemetry } from '../../../../shared/telemetry'
import { ROAD_HEADERS } from './road'

const roadTo = (roads: DurableObjectNamespace, main: string): DurableObjectStub =>
  roads.get(roads.idFromName(main))

/** Lead a machine's WebSocket to the road of the one that is lent to. */
export const enterRoad = (
  roads: DurableObjectNamespace,
  main: string,
  worker: string,
  end: string,
): Promise<Response> =>
  roadTo(roads, main).fetch('https://road/', {
    headers: { Upgrade: 'websocket', [ROAD_HEADERS.end]: end, [ROAD_HEADERS.worker]: worker },
  })

/** End what a machine has open to one that it may lend to no more. Best effort: it can open nothing new. */
export async function leaveRoad(
  roads: DurableObjectNamespace,
  main: string,
  worker: string,
): Promise<void> {
  try {
    await roadTo(roads, main).fetch('https://road/', {
      method: 'DELETE',
      headers: { [ROAD_HEADERS.worker]: worker },
    })
  } catch (error) {
    telemetry.transient('lending', 'the connections of a lender were not ended', { error })
  }
}
