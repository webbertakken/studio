import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import {
  STUDIO_SESSION_PATH,
  StudioSessionRefusals,
  type StudioSessionIdentity,
} from '../../shared/kernel'
import {
  installTelemetrySink,
  type TelemetrySinkHandle,
  anyString,
  objectContaining,
  aPlayerUid,
} from '../../shared/kernel/testing'
import { OPERATOR_SESSION_CACHE_TTL_MS, verifyOperatorSession } from './operatorSession'

const API = 'http://api.test'

let tokenSequence = 0
/** A token no earlier test has cached a verdict for. */
const freshToken = (): string => `session-${++tokenSequence}.signature+/=`

const operator = (uid = 'operator-uid'): StudioSessionIdentity => ({
  uid: aPlayerUid(uid),
  name: 'Webber',
  email: 'webber@example.com',
  picture: null,
  signInProvider: 'google.com',
})

type Answer = { status: number; body: unknown } | Error

function serve(answer: Answer) {
  const fetchMock = vi.fn(async (_url: string, _init?: RequestInit) => {
    if (answer instanceof Error) throw answer
    return Response.json(answer.body, { status: answer.status })
  })
  vi.stubGlobal('fetch', fetchMock)
  return fetchMock
}

const verify = (token: string) =>
  verifyOperatorSession({ apiBaseUrl: API, token, syncToken: 'sync-secret' })

/** As a studio without `GAME_SYNC_TOKEN` (development, or a misconfigured deployment). */
const verifyWithoutSyncToken = (token: string) =>
  verifyOperatorSession({ apiBaseUrl: API, token, syncToken: undefined })

describe('verifyOperatorSession', () => {
  let telemetrySink: TelemetrySinkHandle

  beforeEach(() => {
    telemetrySink = installTelemetrySink()
  })

  afterEach(() => {
    telemetrySink.uninstall()
    vi.unstubAllGlobals()
    vi.useRealTimers()
  })

  it('asks the API who the token names, as the studio', async () => {
    const fetchMock = serve({ status: 200, body: operator() })
    const token = freshToken()

    const verdict = await verify(token)

    expect(verdict).toEqual({ kind: 'operator', identity: operator() })
    expect(fetchMock).toHaveBeenCalledWith(`${API}${STUDIO_SESSION_PATH}`, {
      method: 'POST',
      headers: { Authorization: 'Bearer sync-secret', 'Content-Type': 'application/json' },
      body: JSON.stringify({ token }),
    })
  })

  it('asks without a credential where the studio holds no sync token (development)', async () => {
    const fetchMock = serve({ status: 200, body: operator() })

    await verifyWithoutSyncToken(freshToken())

    expect(fetchMock.mock.calls[0]?.[1]?.headers).toEqual({ 'Content-Type': 'application/json' })
  })

  it('reuses a verified operator within the cache period', async () => {
    const fetchMock = serve({ status: 200, body: operator() })
    const token = freshToken()
    await verify(token)

    const verdict = await verify(token)

    expect(verdict.kind).toBe('operator')
    expect(fetchMock).toHaveBeenCalledTimes(1)
  })

  it('asks again once the cache period has passed, so a revoked session ends', async () => {
    vi.useFakeTimers({ toFake: ['Date'] })
    serve({ status: 200, body: operator() })
    const token = freshToken()
    await verify(token)

    serve({ status: 401, body: { error: StudioSessionRefusals.invalidSession } })
    vi.advanceTimersByTime(OPERATOR_SESSION_CACHE_TTL_MS + 1)

    expect(await verify(token)).toEqual({
      kind: 'refused',
      refusal: StudioSessionRefusals.invalidSession,
    })
  })

  it.each([
    [StudioSessionRefusals.invalidSession, 401],
    [StudioSessionRefusals.guest, 403],
  ])('refuses a token the API answers %s', async (refusal, status) => {
    serve({ status, body: { error: refusal } })

    expect(await verify(freshToken())).toEqual({ kind: 'refused', refusal })
    telemetrySink.expectTelemetry({
      channel: 'trace',
      scope: 'studioAuth',
      message: 'Operator session refused',
    })
  })

  it('never caches a refusal', async () => {
    const fetchMock = serve({ status: 401, body: { error: StudioSessionRefusals.invalidSession } })
    const token = freshToken()
    await verify(token)

    await verify(token)

    expect(fetchMock).toHaveBeenCalledTimes(2)
  })

  it.each([
    ['answers an error', { status: 500, body: { error: 'boom' } }],
    ['answers no operator', { status: 200, body: { uid: 42 } }],
    ['is unreachable', new Error('connect ECONNREFUSED')],
  ])('is unavailable, not refused, when the API %s', async (_label, answer: Answer) => {
    serve(answer)

    expect(await verify(freshToken())).toEqual({ kind: 'unavailable' })
    expect(telemetrySink.entries).toContainEqual(
      objectContaining({ channel: 'degraded', scope: 'studioAuth', message: anyString() }),
    )
  })

  it('keeps a stale operator when a later lookup fails', async () => {
    vi.useFakeTimers({ toFake: ['Date'] })
    serve({ status: 200, body: operator() })
    const token = freshToken()
    await verify(token)

    serve(new Error('connect ECONNREFUSED'))
    vi.advanceTimersByTime(OPERATOR_SESSION_CACHE_TTL_MS + 1)

    expect(await verify(token)).toEqual({ kind: 'operator', identity: operator() })
    telemetrySink.expectTelemetry({
      channel: 'degraded',
      scope: 'studioAuth',
      message: 'Operator session lookup unreachable',
      fieldsContaining: { cached: true },
    })
  })

  it('raises an incident when the API refuses the studio its sync token', async () => {
    serve({ status: 401, body: { error: StudioSessionRefusals.notStudio } })

    expect(await verify(freshToken())).toEqual({ kind: 'unavailable' })
    telemetrySink.expectTelemetry({
      channel: 'incident',
      scope: 'studioAuth',
      message: 'The API refused the studio: GAME_SYNC_TOKEN differs',
    })
  })

  it('degrades where the studio holds no sync token and the API asks for one', async () => {
    serve({ status: 401, body: { error: StudioSessionRefusals.notStudio } })

    expect(await verifyWithoutSyncToken(freshToken())).toEqual({ kind: 'unavailable' })
    telemetrySink.expectTelemetry({
      channel: 'degraded',
      scope: 'studioAuth',
      message: 'No GAME_SYNC_TOKEN: the API verifies no operator for this studio',
    })
  })

  it('keeps the token out of every log', async () => {
    const token = freshToken()
    serve({ status: 401, body: { error: StudioSessionRefusals.invalidSession } })
    await verify(token)
    serve(new Error('unreachable'))
    await verify(token)

    expect(JSON.stringify(telemetrySink.entries)).not.toContain(token)
  })
})
