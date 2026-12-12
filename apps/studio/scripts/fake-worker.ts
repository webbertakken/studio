/**
 * The workers-and-jobs proof against a running studio (`yarn dev`, or any host given as the first
 * argument): a fake worker registers like a fresh install, the owner approves it, it connects on
 * the frozen worker wire, is offered a job the owner creates, completes it with a real PNG, and the
 * asset downloads. It speaks the protocol only; it is never a second studio-worker.
 *
 * Usage: `node scripts/fake-worker.ts [http://localhost:5400]`
 */
import { createHash, randomBytes, randomUUID } from 'node:crypto'
import { crc32, deflateSync } from 'node:zlib'
import { z } from 'zod'

const studioBase = process.argv[2] ?? 'http://localhost:5400'
const wireBase = `${studioBase}/graphics/api`
const generationBase = `${studioBase}/api/v1/generation`
const ownerEmail = process.env.STUDIO_OWNER_EMAIL ?? 'owner@studio.test'
const MODEL = 'z-image-turbo-q4_k_m.gguf'
const HEARTBEAT_INTERVAL_MS = 5_000
const OFFER_TIMEOUT_MS = 30_000

const log = (message: string) => process.stdout.write(`[fake-worker] ${message}\n`)

const capabilities = {
  machineName: 'fake-worker',
  username: 'fake',
  agentVersion: '0.0.0-fake',
  engine: 'fake',
  vramTotalGb: 64,
  vramThresholdGb: 64,
  autoEnabled: true,
  autoStart: true,
  supportedModels: [MODEL],
  taskKinds: ['image'],
}

const registerStatus = z.discriminatedUnion('status', [
  z.object({ status: z.literal('pending') }),
  z.object({ status: z.literal('approved'), workerId: z.string(), authToken: z.string() }),
  z.object({ status: z.literal('rejected'), reason: z.string() }),
])
const frame = z.object({
  type: z.string(),
  claim: z.object({ jobId: z.string() }).optional(),
})
const createdJob = z.object({ id: z.string(), gameId: z.string(), kind: z.string() })
const jobRow = z.object({ id: z.string(), status: z.string(), claimedBy: z.string().nullable() })

const sha256Hex = (value: string) => createHash('sha256').update(value).digest('hex')

async function readJson<T>(response: Response, schema: z.ZodType<T>, what: string): Promise<T> {
  const text = await response.text()
  if (!response.ok) throw new Error(`${what}: HTTP ${response.status} ${text}`)
  return schema.parse(JSON.parse(text))
}

/** PNG building blocks: joined bytes, a big-endian word and a checksummed chunk. */
const join = (parts: readonly Uint8Array[]) => {
  const joined = new Uint8Array(parts.reduce((total, part) => total + part.length, 0))
  let offset = 0
  for (const part of parts) {
    joined.set(part, offset)
    offset += part.length
  }
  return joined
}
const uint32 = (value: number) => {
  const bytes = new Uint8Array(4)
  new DataView(bytes.buffer).setUint32(0, value)
  return bytes
}
const chunk = (type: string, data: Uint8Array) => {
  const body = join([new TextEncoder().encode(type), data])
  return join([uint32(data.length), body, uint32(crc32(body))])
}

/** A real PNG of one colour, `size` pixels square, built by hand so the script needs no codec. */
function solidPng(size: number, rgb: readonly [number, number, number]): Uint8Array<ArrayBuffer> {
  const header = join([uint32(size), uint32(size), new Uint8Array([8, 2, 0, 0, 0])])
  const row = new Uint8Array([0, ...Array.from({ length: size }, () => rgb).flat()])
  const pixels = deflateSync(join(Array.from({ length: size }, () => row)))
  const signature = new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10])
  return join([
    signature,
    chunk('IHDR', header),
    chunk('IDAT', pixels),
    chunk('IEND', new Uint8Array(0)),
  ])
}

/** Sign in as the owner through development sign-in; answers the session cookie header. */
async function ownerCookie(): Promise<string> {
  const response = await fetch(`${studioBase}/api/v1/development/sign-in`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ email: ownerEmail }),
  })
  if (!response.ok)
    throw new Error(`Owner sign-in: HTTP ${response.status} ${await response.text()}`)
  const cookies = response.headers.getSetCookie().map((cookie) => cookie.split(';')[0])
  if (cookies.length === 0) throw new Error('Owner sign-in set no cookie')
  log(`signed in as ${ownerEmail}`)
  return cookies.join('; ')
}

async function register(cookie: string): Promise<{ workerId: string; authToken: string }> {
  const registrationSecret = randomBytes(32).toString('hex')
  const { requestId } = await readJson(
    await fetch(`${wireBase}/workers/register-request`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        installId: randomUUID(),
        registrationSecretHash: sha256Hex(registrationSecret),
        label: 'fake worker',
        capabilities,
        userAgent: 'studio-fake-worker',
      }),
    }),
    z.object({ requestId: z.string() }),
    'Register request',
  )
  const poll = async () =>
    readJson(
      await fetch(`${wireBase}/workers/register-requests/${requestId}`, {
        headers: { authorization: `Bearer ${registrationSecret}` },
      }),
      registerStatus,
      'Registration poll',
    )
  const pending = await poll()
  if (pending.status !== 'pending') throw new Error(`expected pending, got ${pending.status}`)
  log(`registration ${requestId} is pending`)
  await readJson(
    await fetch(`${generationBase}/workers/pending/${requestId}/approve`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', cookie },
      body: '{}',
    }),
    z.unknown(),
    'Approval',
  )
  const first = await poll()
  const second = await poll()
  if (first.status !== 'approved' || second.status !== 'approved')
    throw new Error('expected approved polls')
  if (first.authToken !== second.authToken) throw new Error('a repeat poll changed the auth token')
  log(`approved as worker ${first.workerId}; a repeat poll hands out the same token`)
  return { workerId: first.workerId, authToken: first.authToken }
}

/** Connect, say hello, wait for the welcome; answers the socket and the next offer's job id. */
async function connect(workerId: string, authToken: string) {
  const url = `${wireBase.replace(/^http/, 'ws')}/workers/${workerId}/connect`
  const socket: unknown = Reflect.construct(WebSocket, [
    url,
    { headers: { authorization: `Bearer ${authToken}` } },
  ])
  if (!(socket instanceof WebSocket)) throw new Error('This runtime built no WebSocket')
  const send = (value: unknown) => socket.send(JSON.stringify(value))
  const offer = Promise.withResolvers<string>()
  const welcomed = new Promise<void>((resolve, reject) => {
    socket.addEventListener('message', (event) => {
      const parsed = frame.parse(JSON.parse(String(event.data)))
      if (parsed.type === 'welcome') resolve()
      if (parsed.type === 'error') reject(new Error(`studio error frame: ${String(event.data)}`))
      if (parsed.type === 'offer' && parsed.claim) offer.resolve(parsed.claim.jobId)
    })
    socket.addEventListener('error', () => reject(new Error('worker socket failed')))
    socket.addEventListener('close', (event) =>
      reject(new Error(`worker socket closed ${event.code}`)),
    )
  })
  await new Promise<void>((resolve) => socket.addEventListener('open', () => resolve()))
  send({ type: 'hello', authToken, capabilities })
  await welcomed
  log('worker socket welcomed')
  const heartbeat = setInterval(
    () => send({ type: 'heartbeat', capabilities, currentJobId: null }),
    HEARTBEAT_INTERVAL_MS,
  )
  return {
    socket,
    send,
    offered: offer.promise,
    stop: () => (clearInterval(heartbeat), socket.close()),
  }
}

const withTimeout = <T>(promise: Promise<T>, what: string): Promise<T> =>
  Promise.race([
    promise,
    new Promise<T>((_, reject) =>
      setTimeout(() => reject(new Error(`${what} timed out`)), OFFER_TIMEOUT_MS),
    ),
  ])

async function main() {
  const cookie = await ownerCookie()
  const { workerId, authToken } = await register(cookie)
  const worker = await connect(workerId, authToken)
  try {
    const job = await readJson(
      await fetch(`${generationBase}/jobs/create`, {
        method: 'POST',
        headers: { 'content-type': 'application/json', cookie },
        body: JSON.stringify({
          model: MODEL,
          task: { kind: 'image', prompt: 'a fake worker proof' },
        }),
      }),
      createdJob,
      'Create job',
    )
    log(`created job ${job.id}`)
    const offeredId = await withTimeout(worker.offered, 'The offer')
    if (offeredId !== job.id) throw new Error(`offered ${offeredId}, expected ${job.id}`)
    worker.send({ type: 'accept', jobId: job.id })
    log(`offered and accepted ${job.id}`)

    const form = new FormData()
    form.set('image', new Blob([solidPng(64, [51, 170, 119])], { type: 'image/png' }), 'image.png')
    form.set('ext', 'png')
    form.set('prompt', 'a fake worker proof')
    await readJson(
      await fetch(`${wireBase}/workers/${workerId}/jobs/${job.id}/complete`, {
        method: 'POST',
        headers: { authorization: `Bearer ${authToken}` },
        body: form,
      }),
      z.object({ ok: z.literal(true) }),
      'Complete',
    )
    worker.send({ type: 'readyForMore' })
    const done = await readJson(
      await fetch(`${generationBase}/jobs/${job.id}`, { headers: { cookie } }),
      jobRow,
      'Read job',
    )
    if (done.status !== 'done') throw new Error(`job ${job.id} is ${done.status}, expected done`)
    log(`job ${job.id} is done, claimed by ${done.claimedBy ?? 'nobody'}`)

    const asset = await fetch(
      `${generationBase}/assets/${job.gameId}/${job.kind}/${job.id}/latest.png`,
    )
    const bytes = new Uint8Array(await asset.arrayBuffer())
    if (!asset.ok || bytes[1] !== 0x50 || bytes[2] !== 0x4e || bytes[3] !== 0x47)
      throw new Error(`asset download: HTTP ${asset.status}, ${bytes.length} bytes, not a PNG`)
    log(`asset ${job.gameId}/${job.kind}/${job.id} downloads as a PNG (${bytes.length} bytes)`)
    log('PASS')
  } finally {
    worker.stop()
  }
}

main().catch((error: unknown) => {
  process.stderr.write(
    `[fake-worker] FAIL ${error instanceof Error ? error.message : String(error)}\n`,
  )
  process.exitCode = 1
})
