/**
 * What the benchmark of picture models (docs/specs/009-generation/picture-benchmark.md) shares with the rest of the
 * studio: its modes, the ids of its cases and models, and where the jobs it queues keep their pictures.
 */
import type { PrivateAssetPolicy } from '../kernel'

export const BENCH_MODES = ['removal', 'edit', 'generate'] as const
export type BenchMode = (typeof BENCH_MODES)[number]

/** Ids of cases and models: lowercase slugs. */
export const BENCH_ID_PATTERN = /^[a-z0-9][a-z0-9.-]{0,63}$/

export const isBenchId = (value: unknown): value is string =>
  typeof value === 'string' && BENCH_ID_PATTERN.test(value)

/**
 * The game id of the benchmark's jobs on the shared studio worker queue (like `_verification`):
 * out of every project's content, and its pictures private like the sources it edits.
 */
export const BENCH_JOB_GAME_ID = '_bench'

/** The benchmark's job pictures are edits of private sources: the whole prefix is private. */
export const BENCH_PRIVATE_ASSETS: PrivateAssetPolicy = {
  keyPrefix: BENCH_JOB_GAME_ID,
  publicTypePrefixes: [],
}
