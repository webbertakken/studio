// Where a benchmark of the judges lies (audio-judges.md, Benchmark): in private storage, under a prefix no public route
// reads. The numbers name the push whose cases belong to them, so that a reader never sees the one with the other's.
import { z } from 'zod'
import { filesByBytes, keysUnder } from '../../../../server/storage/filesByBytes'
import { JUDGE_BENCHMARK_FOLDER } from '../../../../server/storage/privateAssets'
import { retryTransientR2Op } from '../../../../server/storage/retryTransientR2Op'
import { sha256Hex } from '../../../../shared/kernel'
import {
  benchCases,
  type BenchCases,
  benchmarkView,
  type BenchNumbers,
  JudgeBenchmark,
} from '../../../../shared/listening/judgeBenchmark'

const NUMBERS = `${JUDGE_BENCHMARK_FOLDER}/numbers.json`
const CASES = `${JUDGE_BENCHMARK_FOLDER}/cases/`

const kept = z.object({ push: z.string(), numbers: benchmarkView.shape.numbers.unwrap() })

const readJson = async <Value>(
  bucket: R2Bucket,
  key: string,
  schema: z.ZodType<Value>,
): Promise<Value | null> => {
  const object = await retryTransientR2Op(() => bucket.get(key), { label: `get ${key}` })
  return object === null ? null : schema.parse(await object.json())
}

const writeJson = (bucket: R2Bucket, key: string, value: unknown) =>
  retryTransientR2Op(
    () =>
      bucket.put(key, JSON.stringify(value), {
        httpMetadata: { contentType: 'application/json' },
      }),
    { label: `put ${key}` },
  )

const numbers = async (bucket: R2Bucket): Promise<BenchNumbers | null> =>
  (await readJson(bucket, NUMBERS, kept))?.numbers ?? null

const cases = async (bucket: R2Bucket, test: string): Promise<BenchCases | null> => {
  const now = await readJson(bucket, NUMBERS, kept)
  return now === null ? null : readJson(bucket, `${CASES}${now.push}/${test}.json`, benchCases)
}

/** Takes the place of the benchmark before it. Its cases come first and those of the one before go last. */
const publish = async (bucket: R2Bucket, whole: JudgeBenchmark): Promise<void> => {
  const push = (await sha256Hex(new TextEncoder().encode(JSON.stringify(whole)))).slice(0, 16)
  const { cases: _, briefs: __, ...told } = whole
  await Promise.all(
    [...JudgeBenchmark.casesByTest(whole)].map(([test, own]) =>
      writeJson(bucket, `${CASES}${push}/${test}.json`, own),
    ),
  )
  await writeJson(bucket, NUMBERS, { push, numbers: told } satisfies z.infer<typeof kept>)
  const old = (await keysUnder(bucket, CASES)).filter((key) => !key.startsWith(`${CASES}${push}/`))
  if (old.length > 0) await bucket.delete(old)
}

const takes = filesByBytes(`${JUDGE_BENCHMARK_FOLDER}/audio/`, 'sound')

export const BenchmarkStore = { numbers, cases, publish, takes } as const
