/**
 * The workers-and-jobs proof against a running studio (`yarn dev`, or any host given as the first
 * argument): a fake worker registers like a fresh install, the owner approves it, it connects on
 * the frozen worker wire, is offered a job the owner creates, completes it with a real PNG, and the
 * asset downloads. It speaks the protocol only; it is never a second studio-worker.
 *
 * Usage: `node scripts/fake-worker.ts [http://localhost:5400]`
 */
import { z } from 'zod'
import { FAKE_WORKER_MODEL, fakeWorkerStudio, log, readJson } from './fakeWorkerWire.ts'

const studioBase = process.argv[2] ?? 'http://localhost:5400'
const ownerEmail = process.env.STUDIO_OWNER_EMAIL ?? 'owner@studio.test'
const studio = fakeWorkerStudio(studioBase)
const { generationBase } = studio

const createdJob = z.object({ id: z.string(), gameId: z.string(), kind: z.string() })
const jobRow = z.object({ id: z.string(), status: z.string(), claimedBy: z.string().nullable() })

async function main() {
  const cookie = await studio.ownerCookie(ownerEmail)
  const { workerId, authToken } = await studio.register(cookie)
  const worker = await studio.connect(workerId, authToken)
  try {
    const job = await readJson(
      await fetch(`${generationBase}/jobs/create`, {
        method: 'POST',
        headers: { 'content-type': 'application/json', cookie },
        body: JSON.stringify({
          model: FAKE_WORKER_MODEL,
          task: { kind: 'image', prompt: 'a fake worker proof' },
        }),
      }),
      createdJob,
      'Create job',
    )
    log(`created job ${job.id}`)
    await studio.completeThrough({ workerId, authToken }, worker, job.id, 'a fake worker proof')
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
