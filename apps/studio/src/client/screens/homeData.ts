// What Home reads (information-architecture.md, Home). The work in focus must load; the rows beside
// it are read alongside, and one that cannot be read leaves its section empty, logged, never the page.
import {
  loadJobsNow,
  loadMachines,
  loadModelRoles,
} from '../../modules/generation/client/generationApi'
import { loadProviders } from '../../modules/hosted/client/KeysAndCaps'
import { loadWall } from '../../modules/library/client/exploreApi'
import { loadThread } from '../../modules/make/client/playgroundApi'
import { loadAgents } from '../../modules/team/client/Agents'
import { telemetry } from '../../shared/telemetry'
import { type HomeData, NEW_FROM_TEAM_MAX } from './Home'

const orEmpty = async <Value>(part: string, load: () => Promise<Value>, empty: Value) => {
  try {
    return await load()
  } catch (error) {
    telemetry.degraded('client', 'a Home section could not be read; it shows empty', {
      part,
      error,
    })
    return empty
  }
}

export const loadHome = async (owner: boolean): Promise<HomeData> => {
  const [images, roles, jobs, machines, agents, hosted, team] = await Promise.all([
    loadThread(),
    orEmpty('roles', loadModelRoles, {
      defaults: { generate: null, change: null, remove: null },
      overrides: [],
      records: { generate: null, change: null, remove: null },
      judges: { judge_sound: null, judge_music: null },
    }),
    orEmpty('jobs', loadJobsNow, []),
    orEmpty('machines', () => loadMachines(owner), { workers: [], joins: [] }),
    orEmpty('agents', () => loadAgents(), { logins: [], tokens: [], linked: undefined }),
    orEmpty('providers', loadProviders, { month: '', providers: [] }),
    orEmpty('team', () => loadWall({}, NEW_FROM_TEAM_MAX), { bursts: [], next: null }),
  ])
  return {
    images,
    defaults: roles.defaults,
    jobs,
    machines: machines.workers,
    joins: machines.joins,
    logins: agents.logins.filter((login) => login.status === 'pending'),
    providers: hosted.providers,
    team: team.bursts.map((burst) => burst.lead),
  }
}
