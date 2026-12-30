/**
 * The benchmark of the judges (docs/specs/009-generation/audio-judges.md, "Benchmark"): a member reads its numbers; its
 * cases and their takes are the owner's and their agents', who also bring it in (`yarn studio benchmark push`).
 */
import { Hono, type MiddlewareHandler } from 'hono'
import { z } from 'zod'
import { isOwnerBehind } from '../../../../server/auth/ownerBehind'
import { refuse } from '../../../../server/errors'
import { parseBody } from '../../../../server/shared/parseBody'
import { boundedBytes } from '../../../../shared/kernel'
import {
  BENCH_FILE,
  type BenchmarkView,
  judgeBenchmark,
  JudgeBenchmark,
} from '../../../../shared/listening/judgeBenchmark'
import { telemetry } from '../../../../shared/telemetry'
import { BenchmarkStore } from '../judgeBenchmark/benchmarkStore'
import type { GraphicsApp } from '../types'

/** A song of a case is cut to its first half minute; three minutes of FLAC fit. */
const TAKE_MOST = 40_000_000

const namedFiles = z.object({ files: z.array(z.string().regex(BENCH_FILE)).max(20_000) })

const ownersOnly: MiddlewareHandler<GraphicsApp> = async (c, next) => {
  if (!(await isOwnerBehind(c.env, c.get('uid')))) {
    telemetry.trace('access', 'cases of the benchmark refused', {
      uid: c.get('uid'),
      method: c.req.method,
    })
    return refuse(403, 'forbidden', 'The cases of the benchmark are the studio owner’s')
  }
  await next()
  return undefined
}

const fileOf = (name: string): string =>
  BENCH_FILE.test(name)
    ? name
    : refuse(400, 'bad_asset', 'A take is named <sha256>.flac, <sha256>.wav or <sha256>.mp3')

export const judgeBenchmarkRoutes = new Hono<GraphicsApp>()
  .get('/judge-benchmark', async (c) => {
    const [numbers, opensCases] = await Promise.all([
      BenchmarkStore.numbers(c.env.STUDIO_ASSETS),
      isOwnerBehind(c.env, c.get('uid')),
    ])
    return c.json({ numbers, opensCases } satisfies BenchmarkView)
  })

  .get('/judge-benchmark/cases/:test', ownersOnly, async (c) => {
    const cases = await BenchmarkStore.cases(c.env.STUDIO_ASSETS, c.req.param('test'))
    return cases === null ? refuse(404, 'not_found', 'No such test') : c.json(cases)
  })

  .get('/judge-benchmark/takes/:file', ownersOnly, async (c) => {
    const take = await BenchmarkStore.take(
      c.env.STUDIO_ASSETS,
      fileOf(c.req.param('file')),
      c.req.header('range') ?? null,
    )
    return take ?? refuse(404, 'not_found', 'No such take')
  })

  .post('/judge-benchmark/takes/missing', ownersOnly, async (c) => {
    const { files } = await parseBody(c.req.raw, namedFiles)
    return c.json({ missing: await BenchmarkStore.missing(c.env.STUDIO_ASSETS, files) })
  })

  .put('/judge-benchmark/takes/:file', ownersOnly, async (c) => {
    const file = fileOf(c.req.param('file'))
    const data = await boundedBytes(c.req.raw, TAKE_MOST)
    if (data === null) return refuse(413, 'bad_asset', `A take is at most ${TAKE_MOST} bytes`)
    const put = await BenchmarkStore.keepTake(c.env.STUDIO_ASSETS, file, data.slice().buffer)
    return put.ok ? c.json({ file }, 201) : refuse(400, 'bad_asset', put.violation)
  })

  .put('/judge-benchmark', ownersOnly, async (c) => {
    const whole = await parseBody(c.req.raw, judgeBenchmark)
    const missing = await BenchmarkStore.missing(c.env.STUDIO_ASSETS, JudgeBenchmark.filesOf(whole))
    if (missing.length > 0)
      return refuse(409, 'files_missing', `${missing.length} takes were not brought in yet`)
    await BenchmarkStore.publish(c.env.STUDIO_ASSETS, whole)
    telemetry.trace('listening', 'a benchmark of the judges took its place', {
      uid: c.get('uid'),
      judges: whole.judges.length,
      cases: whole.cases.length,
    })
    return c.json({ judges: whole.judges.length, cases: whole.cases.length })
  })
