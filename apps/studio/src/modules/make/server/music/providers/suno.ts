import {
  ProviderApiError,
  classifyHttpStatusAsTransient,
} from '../../../../../server/shared/ProviderApiError'
/**
 * apiframe.ai client for Suno music generation.
 * Uses raw fetch (no SDK) — CF Worker compatible.
 *
 * Flow: submitGeneration -> receive taskId -> pollStatus until done/failed -> get audioUrl
 *
 * ## Severity-split errors
 *
 * `submitGeneration` and `pollStatus` throw a {@link ProviderApiError} on
 * every upstream failure. `isTransient` tells the route handler whether to
 * ship the failure to Sentry Logs (`console.warn` — HTTP 5xx outage, 429
 * rate-limit, network blip) or Sentry Issues (`console.error` — HTTP 4xx
 * auth/validation, malformed request, quota exhaustion). See
 * `apps/studio/src/worker/shared/ProviderApiError.ts` for the policy.
 */
import {
  Codec,
  decodedBody,
  type Decoder,
  isPlainObject,
  messageOf,
} from '../../../../../shared/kernel'

const APIFRAME_BASE_URL = 'https://api.apiframe.pro'
const SUNO_PROVIDER = 'suno'

type SunoGenerationParams = {
  readonly prompt: string
  readonly tags?: string | undefined
  readonly makeInstrumental?: boolean | undefined
  readonly duration?: number | undefined
  readonly title?: string | undefined
  readonly model?: string | undefined
}

type SunoSubmitResult = {
  readonly taskId: string
}

/** A finished song; only its audio is read, the rest is kept when sent. */
type SunoSong = {
  readonly lyrics?: string
  readonly songId?: string
  readonly audioUrl: string
  readonly imageUrl?: string
  readonly videoUrl?: string
}

/** `POST /suno-imagine`: the started task. */
const SUNO_TASK = Codec.object({ task_id: Codec.string })

const SUNO_SONGS: Decoder<SunoSong[]> = Codec.array(
  Codec.object({
    lyrics: Codec.optional(Codec.string),
    songId: Codec.optional(Codec.string),
    audioUrl: Codec.string,
    imageUrl: Codec.optional(Codec.string),
    videoUrl: Codec.optional(Codec.string),
  }),
)

type SunoPollResult = {
  readonly status: 'processing' | 'finished' | 'failed'
  readonly percentage?: number | undefined
  readonly songs?: SunoSong[] | undefined
  readonly error?: string | undefined
}

/**
 * Submits a music generation request to apiframe.ai's Suno endpoint.
 * Returns a task ID for subsequent polling.
 */
export const submitGeneration = async (
  apiKey: string,
  params: SunoGenerationParams,
): Promise<SunoSubmitResult> => {
  const body: Record<string, unknown> = {
    prompt: params.prompt,
    model: params.model ?? 'chirp-v4',
  }

  if (params.tags) body.tags = params.tags
  if (params.makeInstrumental !== undefined) body.make_instrumental = params.makeInstrumental
  if (params.title) body.title = params.title

  let response: Response
  try {
    response = await fetch(`${APIFRAME_BASE_URL}/suno-imagine`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: apiKey,
      },
      body: JSON.stringify(body),
    })
  } catch (networkError) {
    const detail = messageOf(networkError)
    throw new ProviderApiError(`Suno network error: ${detail}`, {
      provider: SUNO_PROVIDER,
      isTransient: true,
      kind: 'network',
      cause: networkError,
    })
  }

  if (!response.ok) {
    const errorBody = await response.text().catch(() => 'Unknown error')
    throw new ProviderApiError(`Suno API error (${response.status}): ${errorBody}`, {
      provider: SUNO_PROVIDER,
      isTransient: classifyHttpStatusAsTransient(response.status),
      kind: 'http',
      httpStatus: response.status,
    })
  }

  const read = await decodedBody(response, SUNO_TASK)
  if (!read.ok) {
    throw new ProviderApiError(`Suno API answer does not read: ${read.reason}`, {
      provider: SUNO_PROVIDER,
      isTransient: false,
      kind: 'http',
      httpStatus: response.status,
    })
  }
  return { taskId: read.value.task_id }
}

/**
 * Polls the apiframe.ai fetch endpoint for the status of a generation task.
 * Returns the current status plus audio data when complete.
 */
export const pollStatus = async (apiKey: string, taskId: string): Promise<SunoPollResult> => {
  let response: Response
  try {
    response = await fetch(`${APIFRAME_BASE_URL}/fetch`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: apiKey,
      },
      body: JSON.stringify({ task_id: taskId }),
    })
  } catch (networkError) {
    const detail = messageOf(networkError)
    throw new ProviderApiError(`Suno poll network error: ${detail}`, {
      provider: SUNO_PROVIDER,
      isTransient: true,
      kind: 'network',
      cause: networkError,
    })
  }

  if (!response.ok) {
    const errorBody = await response.text().catch(() => 'Unknown error')
    throw new ProviderApiError(`Suno poll error (${response.status}): ${errorBody}`, {
      provider: SUNO_PROVIDER,
      isTransient: classifyHttpStatusAsTransient(response.status),
      kind: 'http',
      httpStatus: response.status,
    })
  }

  const answer: unknown = await response.json()
  const data: Readonly<Record<string, unknown>> = isPlainObject(answer) ? answer : {}

  // apiframe returns status as a string; songs are in an array when finished
  const { status } = data

  if (status === 'finished' || status === 'completed') {
    const songs = SUNO_SONGS(data.songs ?? data.result)
    return { status: 'finished', songs: songs.ok ? songs.value : undefined }
  }

  if (status === 'failed' || status === 'error') {
    return {
      status: 'failed',
      error: typeof data.error === 'string' ? data.error : 'Generation failed',
    }
  }

  return {
    status: 'processing',
    percentage: typeof data.percentage === 'number' ? data.percentage : undefined,
  }
}
