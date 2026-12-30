/**
 * A protocol-only worker against a running studio: it registers like a fresh install, the owner
 * approves it, it connects on the frozen worker wire, accepts what it is offered and completes it
 * with a real PNG. It speaks the protocol only; it is never a second studio-worker.
 * Used by `scripts/fake-worker.ts` and the e2e specs.
 */
import { createHash, randomBytes, randomUUID } from 'node:crypto'
import { crc32, deflateSync } from 'node:zlib'
import { z } from 'zod'

export const FAKE_WORKER_MODEL = 'z-image-turbo-q4_k_m.gguf'
const HEARTBEAT_INTERVAL_MS = 5_000
const WAIT_TIMEOUT_MS = 30_000

export const log = (message: string) => process.stdout.write(`[fake-worker] ${message}\n`)

const baseCapabilities = {
  machineName: 'fake-worker',
  username: 'fake',
  agentVersion: '0.0.0-fake',
  engine: 'fake',
  vramTotalGb: 64,
  vramThresholdGb: 64,
  autoEnabled: true,
  autoStart: true,
  supportedModels: [FAKE_WORKER_MODEL],
}

const registerStatus = z.discriminatedUnion('status', [
  z.object({ status: z.literal('pending') }),
  z.object({ status: z.literal('approved'), workerId: z.string(), authToken: z.string() }),
  z.object({ status: z.literal('rejected'), reason: z.string() }),
])
const claim = z.object({ jobId: z.string(), task: z.unknown() })
/** A job as it is offered: its id and what it asks. */
export type FakeClaim = z.infer<typeof claim>
const frame = z.object({
  type: z.string(),
  claim: claim.optional(),
  accepts: z.array(z.string()).optional(),
})

/** A file a fake worker uploads as a job's result. */
export type FakeUpload = {
  readonly bytes: Uint8Array<ArrayBuffer>
  readonly contentType: string
  readonly ext: string
}

const sha256Hex = (value: string) => createHash('sha256').update(value).digest('hex')

export async function readJson<T>(
  response: Response,
  schema: z.ZodType<T>,
  what: string,
): Promise<T> {
  const text = await response.text()
  if (!response.ok) throw new Error(`${what}: HTTP ${response.status} ${text}`)
  return schema.parse(JSON.parse(text))
}

/** Looks until `isSo`, for what the studio does in its own time. */
export const until = async (isSo: () => Promise<boolean>, what: string): Promise<void> => {
  const end = Date.now() + WAIT_TIMEOUT_MS
  while (!(await isSo())) {
    if (Date.now() > end) throw new Error(`${what} timed out`)
    await new Promise((resolve) => setTimeout(resolve, 250))
  }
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
export function solidPng(
  size: number,
  rgb: readonly [number, number, number],
): Uint8Array<ArrayBuffer> {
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

/** What a job is completed with when a caller has no file of its own. */
const TEAL_SQUARE: FakeUpload = {
  bytes: solidPng(64, [51, 170, 119]),
  contentType: 'image/png',
  ext: 'png',
}

const withTimeout = <T>(promise: Promise<T>, what: string): Promise<T> =>
  Promise.race([
    promise,
    new Promise<T>((_, reject) =>
      setTimeout(() => reject(new Error(`${what} timed out`)), WAIT_TIMEOUT_MS),
    ),
  ])

/** The studio at `studioBase`, as a fake worker that takes `taskKinds` and its owner reach it. */
export const fakeWorkerStudio = (
  studioBase: string,
  taskKinds: ReadonlyArray<string> = ['image'],
  /** The inputs it reads beside a task's words, by kind: a job with another is never offered to it. */
  taskInputs: Readonly<Record<string, readonly string[]>> = {},
) => {
  const capabilities = { ...baseCapabilities, taskKinds, taskInputs }
  const wireBase = `${studioBase}/graphics/api`
  const generationBase = `${studioBase}/api/v1/generation`

  /** Sign in as the owner through development sign-in; answers the session cookie header. */
  const ownerCookie = async (email: string): Promise<string> => {
    const response = await fetch(`${studioBase}/api/v1/development/sign-in`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ email }),
    })
    if (!response.ok)
      throw new Error(`Owner sign-in: HTTP ${response.status} ${await response.text()}`)
    const cookies = response.headers.getSetCookie().map((cookie) => cookie.split(';')[0])
    if (cookies.length === 0) throw new Error('Owner sign-in set no cookie')
    log(`signed in as ${email}`)
    return cookies.join('; ')
  }

  const register = async (cookie: string): Promise<{ workerId: string; authToken: string }> => {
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
    if (first.authToken !== second.authToken)
      throw new Error('a repeat poll changed the auth token')
    log(`approved as worker ${first.workerId}; a repeat poll hands out the same token`)
    return { workerId: first.workerId, authToken: first.authToken }
  }

  /**
   * Connect, say hello, wait for the welcome; answers the socket, the next offer's job id and the optional frames
   * the studio's welcome lists.
   */
  const connect = async (workerId: string, authToken: string) => {
    const url = `${wireBase.replace(/^http/, 'ws')}/workers/${workerId}/connect`
    const socket: unknown = Reflect.construct(WebSocket, [
      url,
      { headers: { authorization: `Bearer ${authToken}` } },
    ])
    if (!(socket instanceof WebSocket)) throw new Error('This runtime built no WebSocket')
    const send = (value: unknown) => socket.send(JSON.stringify(value))
    // Offers wait in order until taken; a waiting taker gets the next one.
    const offers: FakeClaim[] = []
    const takers: ((offer: FakeClaim) => void)[] = []
    const offered = (offer: FakeClaim) => {
      const taker = takers.shift()
      if (taker) taker(offer)
      else offers.push(offer)
    }
    /** The next job offered, however long it takes. */
    const nextClaim = (): Promise<FakeClaim> => {
      const waiting = offers.shift()
      return waiting === undefined
        ? new Promise<FakeClaim>((resolve) => takers.push(resolve))
        : Promise.resolve(waiting)
    }
    const nextOffer = async (): Promise<string> =>
      (await withTimeout(nextClaim(), 'The offer')).jobId
    const welcomed = new Promise<ReadonlyArray<string>>((resolve, reject) => {
      socket.addEventListener('message', (event) => {
        const parsed = frame.parse(JSON.parse(String(event.data)))
        if (parsed.type === 'welcome') resolve(parsed.accepts ?? [])
        if (parsed.type === 'error') reject(new Error(`studio error frame: ${String(event.data)}`))
        if (parsed.type === 'offer' && parsed.claim) offered(parsed.claim)
      })
      socket.addEventListener('error', () => reject(new Error('worker socket failed')))
      socket.addEventListener('close', (event) =>
        reject(new Error(`worker socket closed ${event.code}`)),
      )
    })
    await new Promise<void>((resolve) => socket.addEventListener('open', () => resolve()))
    send({ type: 'hello', authToken, capabilities })
    const accepts = await welcomed
    log('worker socket welcomed')
    const heartbeat = setInterval(
      () => send({ type: 'heartbeat', capabilities, currentJobId: null }),
      HEARTBEAT_INTERVAL_MS,
    )
    return {
      socket,
      send,
      nextOffer,
      nextClaim,
      accepts,
      stop: () => (clearInterval(heartbeat), socket.close()),
    }
  }

  /** Complete a claimed job with a file, as a worker uploads its result. */
  const completeWith = async (
    worker: { readonly workerId: string; readonly authToken: string },
    jobId: string,
    upload: FakeUpload,
    prompt: string,
  ): Promise<void> => {
    const form = new FormData()
    form.set(
      'image',
      new Blob([upload.bytes], { type: upload.contentType }),
      `result.${upload.ext}`,
    )
    form.set('ext', upload.ext)
    form.set('prompt', prompt)
    await readJson(
      await fetch(`${wireBase}/workers/${worker.workerId}/jobs/${jobId}/complete`, {
        method: 'POST',
        headers: { authorization: `Bearer ${worker.authToken}` },
        body: form,
      }),
      z.object({ ok: z.literal(true) }),
      'Complete',
    )
  }

  /**
   * Accept and complete every offer until the job's own: a local studio may still hold jobs queued
   * before, and they are offered first. Those keep their own words, so no one takes them for the job.
   */
  const completeThrough = async (
    worker: { readonly workerId: string; readonly authToken: string },
    socket: { readonly send: (value: unknown) => void; readonly nextOffer: () => Promise<string> },
    jobId: string,
    prompt: string,
    upload: FakeUpload = TEAL_SQUARE,
  ): Promise<void> => {
    for (;;) {
      const offeredId = await socket.nextOffer()
      socket.send({ type: 'accept', jobId: offeredId })
      await completeWith(worker, offeredId, upload, offeredId === jobId ? prompt : '')
      socket.send({ type: 'readyForMore' })
      log(offeredId === jobId ? `completed ${jobId}` : `completed ${offeredId}, queued before`)
      if (offeredId === jobId) return
    }
  }

  return { generationBase, ownerCookie, register, connect, completeWith, completeThrough }
}
