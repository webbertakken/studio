import {
  decodeAgentLoginStart,
  decodeAgentTokenGrant,
  type AgentLoginStart,
  type AgentTokenGrant,
} from '../../src/shared/agentAccess/index'
/**
 * The device-style sign-in (docs/specs/015-studio/agent-access.md#signing-in): ask the studio for a
 * sign-in request, show its code and link, and poll until a person approves it in the studio.
 */
import { bodyFields, sleep } from '../../src/shared/kernel'
import { errorFromResponse, readAnswer, StudioError } from './errors'

const ENDED: Record<string, string> = {
  denied: 'The sign-in request was denied in the studio',
  expired: 'The sign-in request expired before it was approved',
  spent: 'The sign-in request was already used',
}

export async function deviceLogin(options: {
  studio: string
  label?: string | undefined
  /** Shown the code and link as soon as the studio answers. */
  onStart: (start: AgentLoginStart) => void | Promise<void>
  fetchImpl?: typeof fetch | undefined
  sleepImpl?: ((ms: number) => Promise<void>) | undefined
}): Promise<AgentTokenGrant> {
  const fetchImpl = options.fetchImpl ?? fetch
  const wait = options.sleepImpl ?? sleep
  const post = async (path: string, body: unknown) => {
    try {
      return await fetchImpl(`${options.studio}${path}`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify(body),
      })
    } catch (error) {
      throw new StudioError('network', `${options.studio} could not be reached: ${String(error)}`)
    }
  }

  const started = await post('/api/v1/agents/logins', options.label ? { label: options.label } : {})
  if (!started.ok) throw await errorFromResponse('POST', '/api/v1/agents/logins', started)
  const start = await readAnswer(started, decodeAgentLoginStart, 'POST /api/v1/agents/logins')
  await options.onStart(start)

  const pollPath = `/api/v1/agents/logins/${start.loginId}/poll`
  for (;;) {
    await wait(start.intervalMs)
    let polled: Response
    try {
      polled = await post(pollPath, { deviceCode: start.deviceCode })
    } catch (error) {
      // A blip (sleep, a dropped connection) is waited out; the request expires on its own.
      if (error instanceof StudioError && error.kind === 'network') continue
      throw error
    }
    if (polled.status === 202) continue
    if (polled.status === 200) return readAnswer(polled, decodeAgentTokenGrant, `POST ${pollPath}`)
    if (polled.status === 410) {
      const { status: ended } = await bodyFields(polled)
      const status = typeof ended === 'string' ? ended : undefined
      throw new StudioError(
        'auth',
        ENDED[status ?? ''] ?? `The sign-in request ended (${status})`,
        {
          fix: 'yarn studio auth login',
        },
      )
    }
    // A brief rate limit is waited out; anything else ends the login.
    if (polled.status === 429) continue
    throw await errorFromResponse('POST', pollPath, polled)
  }
}
