// What stands under Make's empty composer (information-architecture.md, Make: nothing open). Each part is read
// alongside the others; one that cannot be read leaves its section empty, logged, never the page.
import { loadJobsNow, loadMachines } from '../../modules/generation/client/generationApi'
import { loadProviders } from '../../modules/hosted/client/KeysAndCaps'
import { loadWall } from '../../modules/library/client/exploreApi'
import { loadDrawings, loadMeshes } from '../../modules/make/client/playgroundApi'
import { loadQueues } from '../../modules/review/client/reviewApi'
import { loadAgents } from '../../modules/team/client/Agents'
import type { Me } from '../../shared/team'
import { telemetry } from '../../shared/telemetry'
import { type MakeStartData, NEW_FROM_TEAM_MAX } from './MakeStart'

/** Enough runs to hold the maker's songs and models among many pictures, and the others' work among the maker's. */
const BURSTS_READ = 12

const orEmpty = async <Value>(part: string, load: () => Promise<Value>, empty: Value) => {
  try {
    return await load()
  } catch (error) {
    telemetry.degraded('client', 'a part of the start page could not be read; it shows empty', {
      part,
      error,
    })
    return empty
  }
}

const NO_BURSTS = { bursts: [], next: null }

export const loadMakeStart = async (me: Me): Promise<MakeStartData> => {
  const [own, team, jobs, machines, agents, hosted, queues, drawings, meshes] = await Promise.all([
    orEmpty('own works', () => loadWall({ maker: me.id }, BURSTS_READ), NO_BURSTS),
    orEmpty('team', () => loadWall({}, BURSTS_READ), NO_BURSTS),
    orEmpty('jobs', loadJobsNow, []),
    orEmpty('machines', () => loadMachines(me.role === 'owner'), { workers: [], joins: [] }),
    orEmpty('agents', () => loadAgents(), { logins: [], tokens: [], linked: undefined }),
    orEmpty('providers', loadProviders, { month: '', providers: [] }),
    orEmpty('review', loadQueues, []),
    orEmpty('drawings', loadDrawings, []),
    orEmpty('3D models', loadMeshes, []),
  ])
  return {
    own: own.bursts,
    team: team.bursts
      .map((burst) => burst.lead)
      .filter((made) => made.maker?.id !== me.id)
      .slice(0, NEW_FROM_TEAM_MAX),
    jobs,
    machines: machines.workers,
    joins: machines.joins,
    logins: agents.logins.filter((login) => login.status === 'pending'),
    providers: hosted.providers,
    drawing: drawings[0],
    mesh: meshes[0],
    toReview: queues.reduce((total, queue) => total + queue.waiting, 0),
  }
}
