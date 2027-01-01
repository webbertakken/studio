/**
 * The Playground module, mounted under `/playground` (docs/specs/015-studio/playground.md): an
 * account's pictures and the runs of a role that make them, its 3D runs and its SVG runs. The run-input route serves a local
 * run's inputs to the worker running it, before the studio's auth (a worker has no studio login).
 */

import { retryableD1 } from '../../../../server/db/withD1Retry'
import { studioModule } from '../../../../server/shared/studioModule'
import { OverrideHolder } from '../../../generation/server/modelParameterStore'
import { runRoleDependenciesOf } from '../../../generation/server/roles/dependencies'
import { meshRoutes } from './meshes'
import { MeshRepository } from './meshRepository'
import { modeRoutes } from './modes'
import { paceRoutes } from './pace'
import { pictureRunDependenciesOf } from './pictureRunDependencies'
import { PlaygroundRepository } from './repository'
import { playgroundRoutes, runInputRoutes } from './routes'
import { SvgRepository } from './svgRepository'
import { svgRoutes } from './svgs'
import type { PlaygroundApp } from './types'

export default studioModule<PlaygroundApp>({
  name: 'playground',
  provide: async (c, next) => {
    const origin = new URL(c.req.url).origin
    // Read when a job is queued, after the studio's auth has named the caller.
    const own = () => OverrideHolder.ownOf(c.get('uid'), c.get('app'))
    c.set('playgroundRepository', new PlaygroundRepository(retryableD1(c.env.STUDIO_DB)))
    c.set('runRoleDeps', runRoleDependenciesOf(c.env, origin, own))
    c.set('meshRepository', new MeshRepository(retryableD1(c.env.STUDIO_DB)))
    c.set('meshDependencies', pictureRunDependenciesOf(c.env, origin, 'mesh', own))
    c.set('svgRepository', new SvgRepository(retryableD1(c.env.STUDIO_DB)))
    c.set('svgDependencies', pictureRunDependenciesOf(c.env, origin, 'svg', own))
    c.set('now', () => new Date().toISOString())
    c.set('newId', () => crypto.randomUUID())
    await next()
  },
  publicRoutes: (api) => api.route('/', runInputRoutes),
  routes: (api) =>
    api
      .route('/', modeRoutes)
      .route('/', paceRoutes)
      .route('/', playgroundRoutes)
      .route('/', meshRoutes)
      .route('/', svgRoutes),
})
