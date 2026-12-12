/**
 * What the studio's Settings section reads about hosted providers
 * (docs/specs/015-studio/hosted-models.md, "Settings").
 */

import { Codec, Tolerant, type Decoder } from '../kernel'
import { FTD_BENCH_MODES } from '../types/ftdBench'
import { HOSTED_CALL_STATUSES, HOSTED_FAILURES, HOSTED_REFUSALS, type HostedCall } from './calls'
import { HOSTED_PROVIDERS, type HostedProvider } from './providers'

/** One of a provider's last calls, as the panel lists it. */
export type HostedCallView = Pick<
  HostedCall,
  | 'id'
  | 'modelId'
  | 'mode'
  | 'status'
  | 'reason'
  | 'error'
  | 'costMicroUsd'
  | 'estimateMicroUsd'
  | 'createdAt'
>

export type HostedProviderView = {
  readonly provider: HostedProvider
  readonly label: string
  /** Its key is a secret of this environment. */
  readonly configured: boolean
  readonly capCents: number
  readonly capUpdatedBy: string | null
  readonly capUpdatedAt: string
  /** This month's spend: settled costs, else reserved estimates. */
  readonly spentMicroUsd: number
  readonly calls: number
  readonly refused: number
  readonly failed: number
  readonly recent: ReadonlyArray<HostedCallView>
}

export type HostedProvidersAnswer = {
  /** The month the spend is for, `YYYY-MM` (UTC). */
  readonly month: string
  readonly providers: ReadonlyArray<HostedProviderView>
}

const decodeHostedCallView: Decoder<HostedCallView> = Codec.object({
  id: Codec.string,
  modelId: Codec.string,
  mode: Codec.growable(FTD_BENCH_MODES),
  status: Codec.growable(HOSTED_CALL_STATUSES),
  reason: Tolerant.fallback(
    Codec.nullable(Codec.growable([...HOSTED_REFUSALS, ...HOSTED_FAILURES])),
    null,
    'hosted call reason',
  ),
  error: Codec.nullable(Codec.string),
  costMicroUsd: Codec.nullable(Codec.number),
  estimateMicroUsd: Codec.number,
  createdAt: Codec.string,
})

/**
 * A provider as the panel shows it. A provider, a call status or a mode is a list a newer server can
 * grow: the provider or the call that holds a newer one is dropped, and a newer reason reads as
 * none, each logged once.
 */
const decodeHostedProviderView: Decoder<HostedProviderView> = Codec.object({
  provider: Codec.growable(HOSTED_PROVIDERS),
  label: Codec.string,
  configured: Codec.boolean,
  capCents: Codec.number,
  capUpdatedBy: Codec.nullable(Codec.string),
  capUpdatedAt: Codec.string,
  spentMicroUsd: Codec.number,
  calls: Codec.number,
  refused: Codec.number,
  failed: Codec.number,
  recent: Tolerant.list(decodeHostedCallView, 'hosted call'),
})

/** `GET /hosted/providers`. */
export const decodeHostedProvidersAnswer: Decoder<HostedProvidersAnswer> = Codec.object({
  month: Codec.string,
  providers: Tolerant.list(decodeHostedProviderView, 'hosted provider'),
})

/** `PUT /hosted/providers/:provider/cap`: the provider with its new cap. */
export type HostedProviderAnswer = { readonly provider: HostedProviderView }

export const decodeHostedProviderAnswer: Decoder<HostedProviderAnswer> = Codec.object({
  provider: decodeHostedProviderView,
})

/** The last calls the panel lists per provider. */
export const HOSTED_RECENT_CALLS = 10

export const hostedCallView = (call: HostedCall): HostedCallView => ({
  id: call.id,
  modelId: call.modelId,
  mode: call.mode,
  status: call.status,
  reason: call.reason,
  error: call.error,
  costMicroUsd: call.costMicroUsd,
  estimateMicroUsd: call.estimateMicroUsd,
  createdAt: call.createdAt,
})
