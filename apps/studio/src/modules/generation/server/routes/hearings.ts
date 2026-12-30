/**
 * Any files heard by a judge (docs/specs/009-generation/audio-judges.md): each file is brought in by itself, then the
 * hearing is asked for, then read until it is done. The worker brings a take in by the address its job names.
 */
import { and, eq } from 'drizzle-orm'
import { Hono } from 'hono'
import { graphicsJobs } from '../../../../server/db/graphicsSchema'
import { refuse } from '../../../../server/errors'
import { AssetMedia } from '../../../../server/storage/assetMedia'
import { jobReaderOf, jobsOpenTo } from '../../../../server/storage/privateProjects'
import { serveObject } from '../../../../server/storage/serveObject'
import { decodedBody, Json, sha256Hex } from '../../../../shared/kernel'
import {
  decodeAskedHearing,
  HEARD_FILE_MOST,
  type HearingView,
  isHeardFile,
} from '../../../../shared/listening/hearingApi'
import { JudgeWeights } from '../../../../shared/listening/judgeWeights'
import { Weighing } from '../../../../shared/listening/weighing'
import { telemetry } from '../../../../shared/telemetry'
import { decodeAudioJudgeTask, takesRefusal } from '../../../../shared/types/audioJudge'
import { Hearings } from '../hearings/hearings'
import { TakeAddress } from '../hearings/takeAddress'
import { jobStatusOf } from '../jobStatus'
import { OverrideHolder } from '../modelParameterStore'
import type { GraphicsApp } from '../types'

/** The project a hearing that belongs to no game stands under, as every loose job does. */
const PROJECT = 'adhoc'

/** Where a member's file lies: nobody else's hearing opens it, and no public route reads it. */
const heardKey = (uid: string, file: string): string => `${PROJECT}/run-inputs/heard-${uid}-${file}`

/** Brings a take to its worker: the key in the address is the capability, while the job is in flight. */
export const hearingInputRoutes = new Hono<GraphicsApp>().get(
  '/run-input/:job/:key/:storage{.+}',
  async (c) => {
    const { job: id, key, storage } = c.req.param()
    const job = await c
      .get('database')
      .select({ status: graphicsJobs.status, task: graphicsJobs.task })
      .from(graphicsJobs)
      .where(and(eq(graphicsJobs.id, id), eq(graphicsJobs.kind, 'audio_judge')))
      .get()
    const inFlight = job?.status === 'queued' || job?.status === 'claimed'
    const stored =
      job && inFlight ? TakeAddress.storageKey(job.task, id, { key, storageKey: storage }) : null
    const served =
      stored === null
        ? null
        : await serveObject(c.env.STUDIO_ASSETS, stored, {
            cacheHeaders: () => ({ 'Cache-Control': 'private, no-store' }),
          })
    if (served !== null) return served
    telemetry.trace('listening', 'a take was not handed out', {
      jobId: id,
      status: job?.status ?? null,
      isFileGone: stored !== null,
    })
    return c.notFound()
  },
)

export const hearingRoutes = new Hono<GraphicsApp>()
  .put('/hearings/files/:file', async (c) => {
    const file = c.req.param('file')
    if (!isHeardFile(file))
      return refuse(400, 'bad_asset', 'A file is named <sha256>.wav or <sha256>.mp3')
    if (Number(c.req.header('content-length') ?? 0) > HEARD_FILE_MOST)
      return refuse(413, 'bad_asset', `A take is at most ${HEARD_FILE_MOST} bytes`)
    const data = await c.req.arrayBuffer()
    if (data.byteLength > HEARD_FILE_MOST)
      return refuse(413, 'bad_asset', `A take is at most ${HEARD_FILE_MOST} bytes`)
    const [hash, ext = ''] = file.split('.')
    if ((await sha256Hex(data)) !== hash)
      return refuse(400, 'bad_asset', 'These bytes have another name')
    const type = AssetMedia.contentTypeOf({ type: 'sound', ext, data })
    if (!type.ok) return refuse(400, 'bad_asset', type.violation)
    await c.env.STUDIO_ASSETS.put(heardKey(c.get('uid'), file), data, {
      httpMetadata: { contentType: type.value },
    })
    return c.json({ file }, 201)
  })

  .post('/hearings', async (c) => {
    const decoded = await decodedBody(c.req, decodeAskedHearing)
    if (!decoded.ok) return refuse(400, 'bad_request', decoded.reason)
    const { takes, ...asked } = decoded.value
    const refusal =
      takesRefusal(asked.subject, takes.length) ??
      (new Set(takes.map((take) => take.id)).size === takes.length ? null : 'a take stands once')
    if (refusal !== null) return refuse(400, 'bad_request', refusal)
    const judge = await Hearings.judgeFor(c.env.STUDIO_DB, asked.subject)
    if (judge === null)
      return refuse(409, 'no_judge', `The studio has no judge for ${asked.subject} yet`)
    const uid = c.get('uid')
    const files = [...new Set(takes.map((take) => take.file))]
    const kept = await Promise.all(
      files.map(async (file) => (await c.env.STUDIO_ASSETS.head(heardKey(uid, file))) !== null),
    )
    const missing = files.filter((_, index) => !kept[index])
    if (missing.length > 0)
      return refuse(400, 'bad_request', `Not brought in yet: ${missing.join(', ')}`)
    const id = crypto.randomUUID()
    await Hearings.queue(
      c.env,
      c.env.STUDIO_ORIGIN ?? new URL(c.req.url).origin,
      {
        id,
        project: PROJECT,
        judge,
        ...asked,
        takes: takes.map((take) => ({ id: take.id, storageKey: heardKey(uid, take.file) })),
      },
      OverrideHolder.ownOf(uid, null),
    )
    return c.json({ id }, 201)
  })

  .get('/hearings/:id', async (c) => {
    const row = await c
      .get('database')
      .select()
      .from(graphicsJobs)
      .where(
        and(
          eq(graphicsJobs.id, c.req.param('id')),
          eq(graphicsJobs.kind, 'audio_judge'),
          jobsOpenTo(jobReaderOf(c)),
        ),
      )
      .get()
    const parsed = Json.parse(row?.task ?? '')
    const task = parsed.ok ? decodeAudioJudgeTask(parsed.value) : null
    if (!row || !task?.ok) return refuse(404, 'not_found', 'No such hearing')
    const status = jobStatusOf(row.status)
    const answer = status === 'done' ? Hearings.answerOf(row) : null
    const view: HearingView = {
      id: row.id,
      status: status === 'pending' ? 'queued' : answer?.ok === false ? 'failed' : status,
      model: row.model ?? '',
      subject: task.value.subject,
      questions: task.value.questions,
      error: answer?.ok === false ? answer.violation : (row.lastError ?? null),
      result: answer?.ok ? answer.value.result : null,
      order: answer?.ok
        ? Weighing.weigh(answer.value.result, {
            questions: task.value.questions,
            weights: JudgeWeights.of(row.model, task.value.subject),
          })
        : [],
    }
    return c.json(view)
  })
