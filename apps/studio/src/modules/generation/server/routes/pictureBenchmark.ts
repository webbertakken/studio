/**
 * The benchmark of picture models (docs/specs/009-generation/picture-benchmark.md): a member reads how the models stand;
 * the cases and their pictures are the owner's and their agents', who also bring them in (`yarn studio benchmark push`).
 */
import { Hono } from 'hono'
import { z } from 'zod'
import { isOwnerBehind } from '../../../../server/auth/ownerBehind'
import { retryableD1 } from '../../../../server/db/withD1Retry'
import { refuse } from '../../../../server/errors'
import { parseBody } from '../../../../server/shared/parseBody'
import { boundedBytes } from '../../../../shared/kernel'
import {
  BENCH_PICTURE,
  benchPush,
  BenchPush,
  ownerSays,
} from '../../../../shared/pictureBenchmark/pictureBenchmark'
import { telemetry } from '../../../../shared/telemetry'
import { BENCH_MODES } from '../../../../shared/types/bench'
import { roleOfBenchMode } from '../../../../shared/types/modelRoles'
import { BenchJobs } from '../pictureBenchmark/benchJobs'
import { PictureBenchmarkStore } from '../pictureBenchmark/pictureBenchmarkStore'
import { ModelRoleRepository } from '../roles/modelRoleRepository'
import type { GraphicsApp } from '../types'
import { ownersOnly } from './ownersOnly'

/** A picture of two megapixels is under one megabyte. */
const PICTURE_MOST = 8 * 1024 * 1024

const namedFiles = z.object({ files: z.array(z.string().regex(BENCH_PICTURE)).max(20_000) })

const asked = z.object({
  mode: z.enum(BENCH_MODES),
  reference: z.string().optional(),
  other: z.string().optional(),
})

const fileOf = (name: string): string =>
  BENCH_PICTURE.test(name) ? name : refuse(400, 'bad_asset', 'A picture is named <sha256>.webp')

/**
 * The original a job of the benchmark works on. Released machines fetch a job's picture without a credential, so its
 * address, which nobody can work out, opens it while that job is under way.
 */
export const benchInputRoutes = new Hono<GraphicsApp>().get(
  '/picture-benchmark/inputs/:job/:file',
  async (c) => {
    const { job, file } = c.req.param()
    const isAsked =
      BENCH_PICTURE.test(file) && (await BenchJobs.asksFor(c.get('database'), job, c.req.path))
    const picture = isAsked
      ? await PictureBenchmarkStore.pictures.serve(c.env.STUDIO_ASSETS, file, {
          cache: 'private, no-store',
        })
      : null
    if (picture !== null) return picture
    telemetry.trace('models', 'an original of the picture benchmark was not handed out', {
      jobId: job,
      isFileGone: isAsked,
    })
    return c.notFound()
  },
)

/** The models by name, with the work each takes and whether it may ship: what a connected app names a choice by. */
export const benchModelRoutes = new Hono<GraphicsApp>().get(
  '/picture-benchmark/models',
  async (c) =>
    c.json({ models: await PictureBenchmarkStore.listModels(retryableD1(c.env.STUDIO_DB)) }),
)

export const pictureBenchmarkRoutes = new Hono<GraphicsApp>()
  .get('/picture-benchmark', async (c) => {
    const read = asked.safeParse(c.req.query())
    if (!read.success) return refuse(400, 'bad_request', z.prettifyError(read.error))
    const { mode, reference = null, other = null } = read.data
    const database = retryableD1(c.env.STUDIO_DB)
    const [records, opensCases] = await Promise.all([
      new ModelRoleRepository(database).defaultRecords(),
      isOwnerBehind(c.env, c.get('uid')),
    ])
    const chosen = records[roleOfBenchMode(mode)]
    return c.json(
      await PictureBenchmarkStore.compare(database, {
        mode,
        reference,
        other,
        opensCases,
        chosen: chosen && { modelId: chosen.modelId, since: chosen.since },
      }),
    )
  })

  .get('/picture-benchmark/pictures/:file', ownersOnly, async (c) => {
    const picture = await PictureBenchmarkStore.pictures.serve(
      c.env.STUDIO_ASSETS,
      fileOf(c.req.param('file')),
    )
    return picture ?? refuse(404, 'not_found', 'No such picture')
  })

  .post('/picture-benchmark/pictures/missing', ownersOnly, async (c) => {
    const { files } = await parseBody(c.req.raw, namedFiles)
    return c.json({
      missing: await PictureBenchmarkStore.pictures.missing(c.env.STUDIO_ASSETS, files),
    })
  })

  .put('/picture-benchmark/pictures/:file', ownersOnly, async (c) => {
    const file = fileOf(c.req.param('file'))
    const data = await boundedBytes(c.req.raw, PICTURE_MOST)
    if (data === null) return refuse(413, 'bad_asset', `A picture is at most ${PICTURE_MOST} bytes`)
    const put = await PictureBenchmarkStore.pictures.keep(
      c.env.STUDIO_ASSETS,
      file,
      data.slice().buffer,
    )
    return put.ok ? c.json({ file }, 201) : refuse(400, 'bad_asset', put.violation)
  })

  .put('/picture-benchmark/results/:caseId/:modelId/said', async (c) => {
    // An agent holds a member's role whoever it acts for: this word is the owner's in person.
    if (c.get('role') !== 'owner')
      return refuse(403, 'forbidden', 'Only the owner says whether a result is good')
    const { caseId, modelId } = c.req.param()
    const said = await parseBody(c.req.raw, ownerSays)
    const isKept = await PictureBenchmarkStore.say(
      retryableD1(c.env.STUDIO_DB),
      { caseId, modelId },
      said,
    )
    if (!isKept)
      return refuse(409, 'conflict', 'It ran again meanwhile. Look at the new picture first')
    telemetry.trace('models', 'the owner judged a result of the picture benchmark', {
      caseId,
      modelId,
      verdict: said.verdict,
    })
    return c.json({ verdict: said.verdict, note: said.note })
  })

  .put('/picture-benchmark', ownersOnly, async (c) => {
    const push = await parseBody(c.req.raw, benchPush)
    const database = retryableD1(c.env.STUDIO_DB)
    const [known, missing] = await Promise.all([
      PictureBenchmarkStore.known(database),
      PictureBenchmarkStore.pictures.missing(c.env.STUDIO_ASSETS, BenchPush.picturesOf(push)),
    ])
    const refusal = BenchPush.refusalOf(push, known)
    if (refusal !== null) return refuse(400, 'bad_request', refusal)
    if (missing.length > 0)
      return refuse(409, 'files_missing', `${missing.length} pictures were not brought in yet`)
    await PictureBenchmarkStore.bring(database, push)
    const brought = {
      cases: push.cases.length,
      models: push.models.length,
      results: push.results.length,
      decisions: push.decisions.length,
    }
    telemetry.trace('models', 'rows of the picture benchmark brought in', {
      uid: c.get('uid'),
      ...brought,
    })
    return c.json(brought)
  })
