/**
 * Which hosted providers this environment can call: a provider has a client only when its key is
 * a secret here (docs/specs/015-studio/hosted-models.md, "Providers"). The fake-provider base
 * addresses are honoured in development alone, so a deployed Worker reaches only the real APIs.
 */

import type { StudioEnv } from '../../../server/env'
import type { HostedProvider } from '../../../shared/hosted/providers'
import { createBflClient } from './bflClient'
import type { HostedProviderClient } from './port'
import { createReplicateClient } from './replicateClient'

export type HostedEnv = Pick<
  StudioEnv,
  'MODE' | 'BFL_API_KEY' | 'REPLICATE_API_TOKEN' | 'BFL_API_BASE' | 'REPLICATE_API_BASE'
>

const present = (value: string | undefined): value is string =>
  typeof value === 'string' && value.trim() !== ''

export const hostedClientsOf = (
  env: HostedEnv,
  fetcher: typeof fetch = (input, init) => fetch(input, init),
): Partial<Record<HostedProvider, HostedProviderClient>> => {
  const development = env.MODE === 'development'
  const clients: Partial<Record<HostedProvider, HostedProviderClient>> = {}
  if (present(env.BFL_API_KEY)) {
    clients.bfl = createBflClient({
      key: env.BFL_API_KEY.trim(),
      fetch: fetcher,
      ...(development && present(env.BFL_API_BASE) ? { base: env.BFL_API_BASE } : {}),
    })
  }
  if (present(env.REPLICATE_API_TOKEN)) {
    clients.replicate = createReplicateClient({
      key: env.REPLICATE_API_TOKEN.trim(),
      fetch: fetcher,
      ...(development && present(env.REPLICATE_API_BASE) ? { base: env.REPLICATE_API_BASE } : {}),
    })
  }
  return clients
}
