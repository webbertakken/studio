import type { StudioAuthEnv } from '../../../../server/auth'
import type { StudioAuthContext } from '../../../../server/auth'
import type { RunRoleDependencies } from '../../../generation/server/roles/runRole'
import type { HostedEnv } from '../../../hosted/server/clients'
import type { MeshRepository } from './meshRepository'
import type { PictureRunDependencies } from './pictureRuns'
import type { PlaygroundRepository } from './repository'
import type { SvgRepository } from './svgRepository'

type PlaygroundEnv = StudioAuthEnv &
  HostedEnv & {
    STUDIO_DB: D1Database
    STUDIO_ASSETS: R2Bucket
    WORKER_CONNECTIONS: DurableObjectNamespace
  }

export type PlaygroundApp = {
  Bindings: PlaygroundEnv
  Variables: StudioAuthContext['Variables'] & {
    playgroundRepository: PlaygroundRepository
    runRoleDeps: RunRoleDependencies
    meshRepository: MeshRepository
    meshDependencies: PictureRunDependencies
    svgRepository: SvgRepository
    svgDependencies: PictureRunDependencies
    now: () => string
    newId: () => string
  }
}
