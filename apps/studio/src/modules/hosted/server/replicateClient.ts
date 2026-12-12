/**
 * The Replicate client (api.replicate.com): official models only, which bill per output picture.
 * The base picture is uploaded through the Files API, the prediction created on the model's own
 * `predictions` route and polled at its `urls.get`; the uploads are deleted when the call settles.
 * The token is sent only to Replicate's API host.
 */
import { bodyFields, isPlainObject, PictureFormat } from '../../../shared/kernel'
import { replicateInput } from '../../../shared/hosted/requests'
import {
  downloadPicture,
  HOSTED_MAX_PICTURE_BYTES,
  isProviderAddress,
  providerMessage,
  type HostedProviderClient,
  type ProviderPoll,
} from './port'

const REPLICATE_API_BASE = 'https://api.replicate.com/v1'

type ReplicateOptions = {
  readonly key: string
  readonly base?: string
  readonly fetch?: typeof fetch
}

const firstUrl = (output: unknown): string | null => {
  if (typeof output === 'string' && output !== '') return output
  if (Array.isArray(output) && typeof output[0] === 'string' && output[0] !== '') return output[0]
  return null
}

export const createReplicateClient = (options: ReplicateOptions): HostedProviderClient => {
  const base = (options.base ?? REPLICATE_API_BASE).replace(/\/+$/, '')
  const fetcher = options.fetch ?? fetch
  const auth = { authorization: `Bearer ${options.key}` }
  const ownAddress = (url: string) => isProviderAddress(url, base, 'api.replicate.com')

  const upload = async (bytes: Uint8Array): Promise<string> => {
    const format = PictureFormat.sniff(bytes) ?? 'webp'
    const form = new FormData()
    form.append(
      'content',
      new Blob([bytes.slice()], { type: PictureFormat.contentTypeOf(format) }),
      `input.${PictureFormat.extensionOf(format)}`,
    )
    const response = await fetcher(`${base}/files`, { method: 'POST', headers: auth, body: form })
    if (!response.ok) throw new Error(`Replicate upload ${await providerMessage(response)}`)
    const answer = await bodyFields(response)
    const url = isPlainObject(answer.urls) ? answer.urls.get : undefined
    if (typeof url !== 'string' || url === '') throw new Error('Replicate upload gave no address')
    return url
  }

  const cleanup = async (uploads: ReadonlyArray<string>): Promise<void> => {
    for (const url of uploads) {
      if (!ownAddress(url)) continue
      const response = await fetcher(url, { method: 'DELETE', headers: auth })
      if (!response.ok && response.status !== 404) {
        throw new Error(`Replicate file delete ${await providerMessage(response)}`)
      }
    }
  }

  return {
    provider: 'replicate',

    submit: async (route, request, pictures) => {
      const uploads: string[] = []
      try {
        if (pictures.image) uploads.push(await upload(pictures.image))
      } catch (error) {
        return { kind: 'unreachable', message: String(error), uploads }
      }
      const input = replicateInput(route, request, uploads[0] ?? null)
      let response: Response
      try {
        response = await fetcher(`${base}/models/${route.endpoint}/predictions`, {
          method: 'POST',
          headers: { ...auth, 'content-type': 'application/json' },
          body: JSON.stringify({ input }),
        })
      } catch (error) {
        return { kind: 'unreachable', message: String(error), uploads }
      }
      if (!response.ok) {
        return {
          kind: 'rejected',
          status: response.status,
          message: await providerMessage(response),
          uploads,
        }
      }
      const prediction = await bodyFields(response)
      if (typeof prediction.id !== 'string' || prediction.id === '') {
        return {
          kind: 'rejected',
          status: response.status,
          message: 'Replicate accepted the call without a prediction id',
          uploads,
        }
      }
      const get = isPlainObject(prediction.urls) ? prediction.urls.get : undefined
      return {
        kind: 'accepted',
        taskId: prediction.id,
        pollingUrl: typeof get === 'string' ? get : `${base}/predictions/${prediction.id}`,
        uploads,
        quotedMicroUsd: null,
      }
    },

    poll: async (call): Promise<ProviderPoll> => {
      if (!call.taskId) throw new Error('the call has no Replicate prediction')
      const url =
        call.pollingUrl && ownAddress(call.pollingUrl)
          ? call.pollingUrl
          : `${base}/predictions/${encodeURIComponent(call.taskId)}`
      const response = await fetcher(url, { headers: auth })
      if (!response.ok) throw new Error(`Replicate poll ${await providerMessage(response)}`)
      const prediction = await bodyFields(response)
      const status = typeof prediction.status === 'string' ? prediction.status : 'unknown'
      if (status === 'starting' || status === 'processing') return { kind: 'pending' }
      const picture = firstUrl(prediction.output)
      if (status === 'succeeded' && picture) {
        return { kind: 'ready', pictureUrl: picture, settledMicroUsd: null }
      }
      const reason =
        typeof prediction.error === 'string' && prediction.error !== ''
          ? prediction.error
          : status === 'succeeded'
            ? 'succeeded without a picture'
            : 'no picture'
      return { kind: 'failed', message: `Replicate ${status}: ${reason}`, settledMicroUsd: 0 }
    },

    download: (url) => downloadPicture(fetcher, url, HOSTED_MAX_PICTURE_BYTES),

    cleanup,
  }
}
