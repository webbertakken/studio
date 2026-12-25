/**
 * The hosted gateway (docs/specs/015-studio/hosted-models.md): the one way the studio makes a paid
 * call. It refuses what it cannot send (no key, cap reached, a request the route cannot make),
 * reserves the estimate under the provider's cap before sending, polls a sent call when its state
 * is asked (at most once per interval), stores the finished picture, and settles the cost. Every
 * refusal and failure is logged with the scope `hosted`.
 */

import { trimError, type HostedCall, type HostedRefusal } from '../../../shared/hosted/calls'
import { listedPriceMicroUsd } from '../../../shared/hosted/prices'
import {
  eurOfMicroUsd,
  HOSTED_PROVIDER_LABELS,
  monthOf,
  usdOfMicro,
  type HostedProvider,
} from '../../../shared/hosted/providers'
import {
  bflBody,
  HostedRequestError,
  replicateInput,
  type HostedRequestInput,
} from '../../../shared/hosted/requests'
import { hostedRouteOf, type HostedRoute } from '../../../shared/hosted/routes'
import { telemetry } from '../../../shared/telemetry'
import type { BenchMode } from '../../../shared/types/bench'
import type { HostedPictures, HostedProviderClient } from './port'
import type { HostedRepository, NewHostedCall } from './repository'
import type { HostedResultStore } from './resultStore'

const SCOPE = 'hosted'

/** At most one provider poll per call this often: BFL tasks take 10 to 60 s. */
export const HOSTED_POLL_INTERVAL_MS = 3_000
/** A call still unfinished this long after it was sent fails `timed-out`. */
export const HOSTED_CALL_TIMEOUT_MS = 15 * 60_000
/** Calls one cron sweep advances: well inside a Worker invocation's subrequest budget. */
const HOSTED_SWEEP_LIMIT = 20

export type HostedSubmitInput = {
  /** The call's id: the caller's job id, so its result and its call share a name. */
  readonly id: string
  readonly modelId: string
  readonly mode: BenchMode
  readonly gameId: string
  readonly requestedBy: string
  /** Whose the call is (`JobMaker.stored`): in a private project, the only one who reads it. */
  readonly maker: string
  /** `{game}/{type}/{name}` the finished picture is stored under. */
  readonly assetName: string
  readonly request: HostedRequestInput
  readonly pictures: HostedPictures
}

type HostedSubmitResult =
  | { readonly ok: true; readonly call: HostedCall }
  | {
      readonly ok: false
      readonly reason: HostedRefusal | 'provider-rejected' | 'unreachable'
      readonly message: string
      readonly call: HostedCall | null
    }

export type HostedGatewayDependencies = {
  readonly repository: HostedRepository
  /** A provider is configured when it has a client; one without a key has none. */
  readonly clients: Partial<Record<HostedProvider, HostedProviderClient>>
  readonly storeResult: HostedResultStore
  readonly now: () => string
}

export type HostedGateway = {
  readonly submit: (input: HostedSubmitInput) => Promise<HostedSubmitResult>
  readonly advance: (id: string) => Promise<HostedCall | null>
  readonly sweep: (limit?: number) => Promise<{ readonly advanced: number }>
}

const euros = (microUsd: number): string => `€${eurOfMicroUsd(microUsd).toFixed(2)}`

/** A stand-in for a picture: proves the route can make the request before paying. */
const stand = (present: Uint8Array | null) => (present ? 'picture' : null)

/** Build the body with stand-in pictures: proves the route can make the request before paying. */
const checkRequest = (route: HostedRoute, input: HostedSubmitInput): void => {
  if (route.provider === 'bfl') {
    bflBody(route, input.request, {
      image: stand(input.pictures.image),
      mask: stand(input.pictures.mask),
    })
  } else {
    replicateInput(route, input.request, stand(input.pictures.image))
  }
}

export const createHostedGateway = (dependencies: HostedGatewayDependencies): HostedGateway => {
  const { repository, clients, storeResult, now } = dependencies

  const refuse = async (
    draft: NewHostedCall,
    reason: HostedRefusal,
    message: string,
    fields: Record<string, unknown> = {},
  ): Promise<HostedSubmitResult> => {
    const call = await repository.refuse(draft, reason, message)
    telemetry.degraded(SCOPE, 'hosted call refused', {
      callId: draft.id,
      provider: draft.provider,
      modelId: draft.modelId,
      mode: draft.mode,
      gameId: draft.gameId,
      reason,
      estimateUsd: usdOfMicro(draft.estimateMicroUsd),
      message,
      ...fields,
    })
    return { ok: false, reason, message, call }
  }

  const cleanup = async (
    call: Pick<HostedCall, 'id' | 'provider'>,
    uploads: ReadonlyArray<string>,
  ) => {
    if (uploads.length === 0) return
    try {
      await clients[call.provider]?.cleanup(uploads)
    } catch (error) {
      telemetry.transient(SCOPE, 'hosted upload cleanup failed', {
        callId: call.id,
        provider: call.provider,
        error,
      })
    }
  }

  const fail = async (
    call: HostedCall,
    reason: 'provider-failed' | 'timed-out',
    message: string,
    costMicroUsd: number,
  ): Promise<HostedCall | null> => {
    const settled = await repository.settle(call.id, {
      status: 'failed',
      reason,
      error: trimError(message),
      costMicroUsd,
      resultKey: null,
      at: now(),
    })
    await cleanup(call, call.uploads)
    telemetry.degraded(
      SCOPE,
      reason === 'timed-out' ? 'hosted call timed out' : 'hosted call failed',
      {
        callId: call.id,
        provider: call.provider,
        modelId: call.modelId,
        reason,
        error: trimError(message),
        costUsd: usdOfMicro(costMicroUsd),
      },
    )
    return settled
  }

  const submit = async (input: HostedSubmitInput): Promise<HostedSubmitResult> => {
    const route = hostedRouteOf(input.modelId, input.mode)
    if (!route) {
      const message = `${input.modelId} has no hosted route for ${input.mode}`
      telemetry.degraded(SCOPE, 'hosted call refused', {
        callId: input.id,
        modelId: input.modelId,
        mode: input.mode,
        gameId: input.gameId,
        reason: 'invalid-request',
        message,
      })
      return { ok: false, reason: 'invalid-request', message, call: null }
    }
    const createdAt = now()
    const draft: NewHostedCall = {
      id: input.id,
      provider: route.provider,
      modelId: input.modelId,
      endpoint: route.endpoint,
      mode: input.mode,
      gameId: input.gameId,
      requestedBy: input.requestedBy,
      maker: input.maker,
      assetName: input.assetName,
      estimateMicroUsd: listedPriceMicroUsd(input.modelId, input.mode, createdAt),
      month: monthOf(createdAt),
      createdAt,
    }
    const label = HOSTED_PROVIDER_LABELS[route.provider]
    const client = clients[route.provider]
    if (!client) return refuse(draft, 'no-key', `${label} has no API key in this environment`)
    try {
      checkRequest(route, input)
    } catch (error) {
      if (!(error instanceof HostedRequestError)) throw error
      return refuse(draft, 'invalid-request', error.message)
    }
    if (!(await repository.reserve(draft))) {
      const [spend, cap] = await Promise.all([
        repository.spend(route.provider, draft.month),
        repository.cap(route.provider),
      ])
      const capEur = (cap?.capCents ?? 0) / 100
      return refuse(
        draft,
        'cap-reached',
        `${label}'s monthly cap is reached: ${euros(spend.spentMicroUsd)} of €${capEur.toFixed(2)} spent, this call needs ${euros(draft.estimateMicroUsd)}`,
        { spentEur: eurOfMicroUsd(spend.spentMicroUsd), capEur },
      )
    }

    const sent = await client.submit(route, input.request, input.pictures)
    if (sent.kind === 'accepted') {
      await repository.accept(draft.id, sent)
      telemetry.trace(SCOPE, 'hosted call submitted', {
        callId: draft.id,
        provider: draft.provider,
        modelId: draft.modelId,
        mode: draft.mode,
        gameId: draft.gameId,
        estimateUsd: usdOfMicro(sent.quotedMicroUsd ?? draft.estimateMicroUsd),
      })
      const call = await repository.get(draft.id)
      if (!call) throw new Error(`hosted call ${draft.id} vanished after it was sent`)
      return { ok: true, call }
    }

    // Rejected: the provider made nothing and charges nothing. Unreachable: it may have started,
    // so the estimate stays booked.
    const reason = sent.kind === 'rejected' ? 'provider-rejected' : 'unreachable'
    const message = trimError(sent.message)
    const call = await repository.settle(draft.id, {
      status: 'failed',
      reason,
      error: message,
      costMicroUsd: sent.kind === 'rejected' ? 0 : draft.estimateMicroUsd,
      resultKey: null,
      at: now(),
    })
    await cleanup(draft, sent.uploads)
    telemetry.degraded(
      SCOPE,
      reason === 'provider-rejected'
        ? 'hosted call rejected by provider'
        : 'hosted call unreachable',
      {
        callId: draft.id,
        provider: draft.provider,
        modelId: draft.modelId,
        ...(sent.kind === 'rejected' ? { status: sent.status } : {}),
        error: message,
      },
    )
    return { ok: false, reason, message: `${label}: ${message}`, call }
  }

  const advance = async (id: string): Promise<HostedCall | null> => {
    const call = await repository.get(id)
    if (call?.status !== 'submitted') return call
    const at = now()
    const moment = Date.parse(at)
    if (moment - Date.parse(call.createdAt) > HOSTED_CALL_TIMEOUT_MS) {
      return fail(
        call,
        'timed-out',
        `no picture ${HOSTED_CALL_TIMEOUT_MS / 60_000} minutes after it was sent`,
        call.estimateMicroUsd,
      )
    }
    // Not sent yet (the submit is in flight), or polled a moment ago.
    if (!call.taskId) return call
    if (call.polledAt && moment - Date.parse(call.polledAt) < HOSTED_POLL_INTERVAL_MS) return call
    const client = clients[call.provider]
    if (!client) return call
    await repository.stampPolled(call.id, at)

    let polled
    try {
      polled = await client.poll(call)
    } catch (error) {
      telemetry.transient(SCOPE, 'hosted poll failed', {
        callId: call.id,
        provider: call.provider,
        error,
      })
      return repository.get(call.id)
    }
    if (polled.kind === 'pending') return repository.get(call.id)
    if (polled.kind === 'failed') {
      return fail(call, 'provider-failed', polled.message, polled.settledMicroUsd)
    }

    let resultKey: string
    try {
      resultKey = await storeResult(call, await client.download(polled.pictureUrl))
    } catch (error) {
      telemetry.transient(SCOPE, 'hosted result not stored yet', {
        callId: call.id,
        provider: call.provider,
        error,
      })
      return repository.get(call.id)
    }
    const costMicroUsd = polled.settledMicroUsd ?? call.estimateMicroUsd
    const settled = await repository.settle(call.id, {
      status: 'succeeded',
      reason: null,
      error: null,
      costMicroUsd,
      resultKey,
      at: now(),
    })
    await cleanup(call, call.uploads)
    telemetry.trace(SCOPE, 'hosted call succeeded', {
      callId: call.id,
      provider: call.provider,
      modelId: call.modelId,
      costUsd: usdOfMicro(costMicroUsd),
      seconds: Math.round((Date.parse(now()) - Date.parse(call.createdAt)) / 1000),
    })
    return settled
  }

  const sweep = async (limit = HOSTED_SWEEP_LIMIT) => {
    const inFlight = await repository.listInFlight(limit)
    let advanced = 0
    for (const call of inFlight) {
      const after = await advance(call.id)
      if (after && after.status !== 'submitted') advanced += 1
    }
    telemetry.trace(SCOPE, 'hosted sweep', { inFlight: inFlight.length, advanced })
    return { advanced }
  }

  return { submit, advance, sweep }
}
