// What Home reads (information-architecture.md, Home). The work in focus must load; the rows beside
// it are read alongside, and one that cannot be read leaves its section empty, logged, never the page.
import {
  loadJobs,
  loadMachines,
  loadModelRoles,
} from '../../modules/generation/client/generationApi'
import { loadProviders } from '../../modules/hosted/client/KeysAndCaps'
import { loadThread } from '../../modules/make/client/playgroundApi'
import { loadAgents } from '../../modules/team/client/Agents'
import { telemetry } from '../../shared/telemetry'
import type { HomeData } from './Home'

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
  const [images, roles, jobs, machines, agents, hosted] = await Promise.all([
    loadThread(),
    orEmpty('roles', loadModelRoles, {
      defaults: { generate: null, change: null, remove: null },
      overrides: [],
      records: { generate: null, change: null, remove: null },
    }),
    orEmpty('jobs', loadJobs, []),
    orEmpty('machines', () => loadMachines(owner), { workers: [], joins: [] }),
    orEmpty('agents', () => loadAgents(), { logins: [], tokens: [], linked: undefined }),
    orEmpty('providers', loadProviders, { month: '', providers: [] }),
  ])
  return {
    images,
    defaults: roles.defaults,
    jobs,
    machines: machines.workers,
    joins: machines.joins,
    logins: agents.logins.filter((login) => login.status === 'pending'),
    providers: hosted.providers,
  }
}
