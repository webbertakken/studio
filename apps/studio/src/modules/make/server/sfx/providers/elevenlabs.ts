/**
 * ElevenLabs Text to Sound Effects API client.
 * Uses raw fetch (no SDK) — CF Worker compatible.
 *
 * The ElevenLabs API is synchronous: POST with text prompt, receive audio buffer directly.
 *
 * ## Severity-split errors
 *
 * Every non-OK upstream response throws a {@link ProviderApiError} whose
 * `isTransient` flag reflects whether the failure is an environmental blip
 * (HTTP 5xx outage, 429 rate-limit, network hiccup) or actionable (HTTP
 * 4xx auth/validation). Route handlers branch on the flag to ship the
 * former to Sentry Logs (`console.warn`) and the latter to Sentry Issues
 * (`console.error`). See `apps/studio/src/worker/shared/ProviderApiError.ts`
 * for the policy rationale.
 */

import {
  ProviderApiError,
  classifyHttpStatusAsTransient,
} from '../../../../../server/shared/ProviderApiError'
import { messageOf } from '../../../../../shared/kernel'

const ELEVENLABS_API_URL = 'https://api.elevenlabs.io/v1/sound-generation'
const ELEVENLABS_PROVIDER = 'elevenlabs'

type SfxGenerationParams = {
  readonly prompt: string
  readonly durationSeconds?: number | undefined
  readonly promptInfluence?: number | undefined
}

type SfxGenerationResult = {
  readonly audioBuffer: ArrayBuffer
  readonly contentType: string
}

/**
 * Generates a sound effect from a text prompt.
 * Returns the audio buffer directly (synchronous API).
 */
export const generateSoundEffect = async (
  apiKey: string,
  params: SfxGenerationParams,
): Promise<SfxGenerationResult> => {
  const body: Record<string, unknown> = {
    text: params.prompt,
  }

  if (params.durationSeconds !== undefined) {
    body.duration_seconds = params.durationSeconds
  }

  if (params.promptInfluence !== undefined) {
    body.prompt_influence = params.promptInfluence
  }

  let response: Response
  try {
    response = await fetch(`${ELEVENLABS_API_URL}?output_format=mp3_44100_128`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'xi-api-key': apiKey,
      },
      body: JSON.stringify(body),
    })
  } catch (networkError) {
    // `fetch` itself rejected — DNS failure, offline, TLS issue, etc.
    // Always transient: there's nothing we can do server-side and the user
    // can retry. Surfaces in Sentry Logs via the route handler's warn path.
    const detail = messageOf(networkError)
    throw new ProviderApiError(`ElevenLabs network error: ${detail}`, {
      provider: ELEVENLABS_PROVIDER,
      isTransient: true,
      kind: 'network',
      cause: networkError,
    })
  }

  if (!response.ok) {
    let errorMessage = `ElevenLabs API error (${response.status})`
    try {
      const errorBody = await response.text()
      errorMessage += `: ${errorBody}`
    } catch {
      // Use default error message
    }
    throw new ProviderApiError(errorMessage, {
      provider: ELEVENLABS_PROVIDER,
      isTransient: classifyHttpStatusAsTransient(response.status),
      kind: 'http',
      httpStatus: response.status,
    })
  }

  const audioBuffer = await response.arrayBuffer()
  const contentType = response.headers.get('content-type') ?? 'audio/mpeg'

  return { audioBuffer, contentType }
}
