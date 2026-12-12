/**
 * A bearer token carried as a WebSocket subprotocol. A browser cannot set an `Authorization` header
 * on a WebSocket, so the token rides as a second `Sec-WebSocket-Protocol` value next to a marker;
 * the server verifies it and echoes only the marker, which keeps the token out of URLs, access logs
 * and Workers observability (which records every request URL).
 *
 * A protocol value must be an RFC 9110 token, and a browser refuses to open a socket with any other.
 * A session token's base64 signature carries `+`, `/` and `=`, so the token is percent-encoded on
 * the way out; a Firebase ID token (base64url, migration window) passes unchanged.
 */

export type SubprotocolTokenCarrier = {
  /** Protocol list for the browser `WebSocket` constructor: the marker, then the token if any. */
  readonly buildProtocols: (token?: string | null) => string[]
  /** The token in a `Sec-WebSocket-Protocol` header; `null` for a marker alone, none or a foreign one. */
  readonly extractToken: (header: string | null | undefined) => string | null
}

function fromProtocolValue(value: string): string {
  try {
    return decodeURIComponent(value)
  } catch {
    return value
  }
}

export const SubprotocolToken = {
  /** The carrier for one channel, named by its marker. */
  for: (marker: string): SubprotocolTokenCarrier => ({
    buildProtocols: (token) => (token ? [marker, encodeURIComponent(token)] : [marker]),
    extractToken: (header) => {
      if (!header) return null
      const values = header
        .split(',')
        .map((value) => value.trim())
        .filter(Boolean)
      if (!values.includes(marker)) return null
      const value = values.find((candidate) => candidate !== marker)
      return value === undefined ? null : fromProtocolValue(value)
    },
  }),
} as const
