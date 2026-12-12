/**
 * The Black Forest Labs client (api.bfl.ai, OpenAPI read 7 October 2026): submit a task with the
 * `x-key` header, poll its `polling_url`, download the signed sample. Costs are BFL credits, one
 * credit a cent; BFL refunds a task that ends without a picture. The key never leaves this file's
 * requests, and is sent only to BFL's own hosts.
 */

import { bflBody } from '../../../shared/hosted/requests'
import { isPlainObject, base64Of, bodyFields, Codec, decodedBody } from '../../../shared/kernel'
import {
  downloadPicture,
  HOSTED_MAX_PICTURE_BYTES,
  isProviderAddress,
  providerMessage,
  type HostedProviderClient,
  type ProviderPoll,
} from './port'

const BFL_API_BASE = 'https://api.bfl.ai/v1'

/** Micro-dollars in one BFL credit ($0.01). */
const MICRO_USD_PER_CREDIT = 10_000

const PENDING = new Set(['Pending', 'Queued', 'Processing', 'Reasoning', 'Generating'])

const microUsdOfCredits = (credits: unknown): number | null =>
  typeof credits === 'number' && Number.isFinite(credits)
    ? Math.round(credits * MICRO_USD_PER_CREDIT)
    : null

type BflOptions = {
  readonly key: string
  readonly base?: string
  readonly fetch?: typeof fetch
}

export const createBflClient = (options: BflOptions): HostedProviderClient => {
  const base = (options.base ?? BFL_API_BASE).replace(/\/+$/, '')
  const fetcher = options.fetch ?? fetch
  const headers = { 'x-key': options.key, 'content-type': 'application/json' }

  return {
    provider: 'bfl',

    submit: async (route, request, pictures) => {
      const body = bflBody(route, request, {
        image: pictures.image ? base64Of(pictures.image) : null,
        mask: pictures.mask ? base64Of(pictures.mask) : null,
      })
      let response: Response
      try {
        response = await fetcher(`${base}/${route.endpoint}`, {
          method: 'POST',
          headers,
          body: JSON.stringify(body),
        })
      } catch (error) {
        return { kind: 'unreachable', message: String(error), uploads: [] }
      }
      if (!response.ok) {
        return {
          kind: 'rejected',
          status: response.status,
          message: await providerMessage(response),
          uploads: [],
        }
      }
      const task = await bodyFields(response)
      if (typeof task.id !== 'string' || task.id === '') {
        return {
          kind: 'rejected',
          status: response.status,
          message: 'BFL accepted the call without a task id',
          uploads: [],
        }
      }
      return {
        kind: 'accepted',
        taskId: task.id,
        pollingUrl:
          typeof task.polling_url === 'string'
            ? task.polling_url
            : `${base}/get_result?id=${task.id}`,
        uploads: [],
        quotedMicroUsd: microUsdOfCredits(task.cost),
      }
    },

    poll: async (call): Promise<ProviderPoll> => {
      if (!call.taskId) throw new Error('the call has no BFL task')
      // The key goes only to BFL's own hosts: a polling address elsewhere is ignored.
      const url =
        call.pollingUrl && isProviderAddress(call.pollingUrl, base, 'bfl.ai')
          ? call.pollingUrl
          : `${base}/get_result?id=${encodeURIComponent(call.taskId)}`
      const response = await fetcher(url, { headers: { 'x-key': options.key } })
      if (response.status >= 500 || response.status === 429) {
        throw new Error(`BFL poll answered ${response.status}`)
      }
      const answer = await decodedBody(response, Codec.unknown)
      if (!answer.ok) throw new Error(`BFL poll answered ${response.status} without JSON`)
      const polled: Readonly<Record<string, unknown>> = isPlainObject(answer.value)
        ? answer.value
        : {}
      const status = typeof polled.status === 'string' ? polled.status : 'Unknown'
      if (PENDING.has(status)) return { kind: 'pending' }
      const sample = isPlainObject(polled.result) ? polled.result.sample : undefined
      if (status === 'Ready' && typeof sample === 'string' && sample !== '') {
        return {
          kind: 'ready',
          pictureUrl: sample,
          settledMicroUsd: microUsdOfCredits(polled.cost),
        }
      }
      const details = polled.details ? ` ${JSON.stringify(polled.details)}` : ''
      return {
        kind: 'failed',
        message:
          status === 'Ready' ? 'BFL ended without a picture' : `BFL ended ${status}${details}`,
        settledMicroUsd: microUsdOfCredits(polled.cost) ?? 0,
      }
    },

    download: (url) => downloadPicture(fetcher, url, HOSTED_MAX_PICTURE_BYTES),

    cleanup: async () => {},
  }
}
