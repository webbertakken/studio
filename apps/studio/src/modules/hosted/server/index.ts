/**
 * The hosted gateway as the Worker builds it per request: D1 storage, the providers this
 * environment has keys for, and the WASM picture codec that turns a finished picture into WebP.
 * Worker-only (the codec imports compiled `.wasm`); tests build the gateway from its parts.
 */

import { retryableD1 } from '../../../shared/db/withD1Retry'
import { decodePicture } from '../../../server/shared/codecs/imageDecode'
import { encodeWebpPicture } from '../../../server/shared/codecs/imageEncode'
import { hostedClientsOf, type HostedEnv } from './clients'
import { createHostedGateway, type HostedGateway } from './gateway'
import { HostedRepository } from './repository'
import { createHostedResultStore } from './resultStore'

export type HostedBindings = HostedEnv & {
  readonly STUDIO_DB: D1Database
  readonly STUDIO_ASSETS: R2Bucket
}

export const hostedRepositoryOf = (env: Pick<HostedBindings, 'STUDIO_DB'>): HostedRepository =>
  new HostedRepository(retryableD1(env.STUDIO_DB))

export const hostedGatewayOf = (env: HostedBindings): HostedGateway =>
  createHostedGateway({
    repository: hostedRepositoryOf(env),
    clients: hostedClientsOf(env),
    storeResult: createHostedResultStore(env.STUDIO_ASSETS, {
      decode: decodePicture,
      encode: encodeWebpPicture,
    }),
    now: () => new Date().toISOString(),
  })
