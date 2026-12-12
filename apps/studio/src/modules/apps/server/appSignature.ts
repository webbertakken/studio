// The signature an app's secret puts on a body (connected-apps.md, Deliveries; Session handoff):
// `t=<unix seconds>,v1=<hex HMAC-SHA-256 of "<t>.<body>">`. The studio signs deliveries with it, and
// an app's backend signs its ask for a server token with it.

/** How far a signed request's time may stray from the studio's clock. */
export const SIGNATURE_TOLERANCE_MS = 5 * 60 * 1000

const SIGNATURE_PATTERN = /^t=(\d{1,12}),v1=([0-9a-f]{64})$/

const hmacKey = (secret: string, usage: 'sign' | 'verify') =>
  crypto.subtle.importKey(
    'raw',
    new TextEncoder().encode(secret),
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    [usage],
  )

const hex = (bytes: ArrayBuffer): string =>
  [...new Uint8Array(bytes)].map((byte) => byte.toString(16).padStart(2, '0')).join('')

const bytesOfHex = (text: string): Uint8Array<ArrayBuffer> =>
  new Uint8Array(text.match(/../g)?.map((pair) => Number.parseInt(pair, 16)) ?? [])

/** `t=<unix seconds>,v1=<hex HMAC-SHA-256 of "<t>.<body>">`, as the app verifies it. */
export const signatureOf = async (secret: string, body: string, at: Date): Promise<string> => {
  const seconds = Math.floor(at.getTime() / 1000)
  const mac = await crypto.subtle.sign(
    'HMAC',
    await hmacKey(secret, 'sign'),
    new TextEncoder().encode(`${seconds}.${body}`),
  )
  return `t=${seconds},v1=${hex(mac)}`
}

/** Whether the signature holds for the body under the secret, signed within the tolerance of now. */
export const signatureHolds = async (
  secret: string,
  signature: string,
  body: string,
  now: Date,
): Promise<boolean> => {
  const parts = SIGNATURE_PATTERN.exec(signature)
  if (!parts) return false
  const [, seconds = '', mac = ''] = parts
  if (Math.abs(now.getTime() - Number(seconds) * 1000) > SIGNATURE_TOLERANCE_MS) return false
  // crypto.subtle.verify compares in constant time.
  return crypto.subtle.verify(
    'HMAC',
    await hmacKey(secret, 'verify'),
    bytesOfHex(mac),
    new TextEncoder().encode(`${seconds}.${body}`),
  )
}
