import { describe, expect, it } from 'vitest'
import {
  parseStudioRealtimeEvent,
  REALTIME_WS_PROTOCOL,
  StudioRealtimeWsAuth,
  type StudioRealtimeEvent,
} from './studioRealtime'

const roundTrip = (event: StudioRealtimeEvent): StudioRealtimeEvent | null =>
  parseStudioRealtimeEvent(JSON.stringify(event))

describe('REALTIME_WS_PROTOCOL', () => {
  it('is a stable, RFC6455-token-safe subprotocol marker', () => {
    expect(REALTIME_WS_PROTOCOL).toBe('studio-realtime')
    // token chars only (no comma / whitespace) so it survives the
    // Sec-WebSocket-Protocol header round-trip.
    expect(REALTIME_WS_PROTOCOL).toMatch(/^[A-Za-z0-9!#$%&'*+.^_`|~-]+$/)
  })
})

describe('StudioRealtimeWsAuth', () => {
  it('carries a session token as a legal protocol value and reads it back', () => {
    const sessionToken = 'U2Vzc2lvblRva2VuT2ZUaGlydHlUd29DaGFy.c2ln+bmF0/dXJl='

    const protocols = StudioRealtimeWsAuth.buildProtocols(sessionToken)

    expect(protocols[0]).toBe(REALTIME_WS_PROTOCOL)
    for (const value of protocols) expect(value).toMatch(/^[A-Za-z0-9!#$%&'*+.^_`|~-]+$/)
    expect(StudioRealtimeWsAuth.extractToken(protocols.join(', '))).toBe(sessionToken)
  })

  it('reads no token from the marker alone', () => {
    expect(StudioRealtimeWsAuth.extractToken(REALTIME_WS_PROTOCOL)).toBeNull()
  })
})

describe('parseStudioRealtimeEvent', () => {
  it('round-trips a hello frame', () => {
    expect(roundTrip({ type: 'hello', serverTime: '2026-06-04T00:00:00.000Z' })).toEqual({
      type: 'hello',
      serverTime: '2026-06-04T00:00:00.000Z',
    })
  })

  it('round-trips a jobsChanged frame with a gameId', () => {
    expect(roundTrip({ type: 'jobsChanged', gameId: 'game-of-elements' })).toEqual({
      type: 'jobsChanged',
      gameId: 'game-of-elements',
    })
  })

  it('round-trips a jobsChanged frame with a null gameId (all games)', () => {
    expect(roundTrip({ type: 'jobsChanged', gameId: null })).toEqual({
      type: 'jobsChanged',
      gameId: null,
    })
  })

  it('round-trips a workersChanged frame', () => {
    expect(roundTrip({ type: 'workersChanged' })).toEqual({ type: 'workersChanged' })
  })

  it('rejects non-JSON input', () => {
    expect(parseStudioRealtimeEvent('not json')).toBeNull()
  })

  it('rejects binary frames', () => {
    expect(parseStudioRealtimeEvent(new ArrayBuffer(4))).toBeNull()
  })

  it('rejects an unknown type', () => {
    expect(parseStudioRealtimeEvent(JSON.stringify({ type: 'nope' }))).toBeNull()
  })

  it('rejects a jobsChanged frame with a non-string, non-null gameId', () => {
    expect(parseStudioRealtimeEvent(JSON.stringify({ type: 'jobsChanged', gameId: 7 }))).toBeNull()
  })

  it('rejects a hello frame without a serverTime string', () => {
    expect(parseStudioRealtimeEvent(JSON.stringify({ type: 'hello' }))).toBeNull()
  })

  it('rejects a null payload', () => {
    expect(parseStudioRealtimeEvent('null')).toBeNull()
  })
})
