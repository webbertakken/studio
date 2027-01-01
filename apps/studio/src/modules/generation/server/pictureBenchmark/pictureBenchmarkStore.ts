// The benchmark of picture models in the database (picture-benchmark.md): rows as their runner brought them in, and the
// owner's word beside them. Its pictures lie in private storage, named by their bytes.
import { filesByBytes } from '../../../../server/storage/filesByBytes'
import { PICTURE_BENCHMARK_FOLDER } from '../../../../server/storage/privateAssets'
import {
  type BenchKnown,
  type BenchModel,
  benchPush,
  type BenchPush,
  type Comparison,
  comparison,
  type OwnerSays,
  type ShownResult,
} from '../../../../shared/pictureBenchmark/pictureBenchmark'
import { pairOf, standingOf } from '../../../../shared/pictureBenchmark/standing'
import type { BenchMode } from '../../../../shared/types/bench'

/** As a batch needs it: what is written at once is written whole or not at all. */
type Database = Pick<D1Database, 'prepare' | 'batch'>

type Told = { readonly told: string }
type ResultRow = Told & { readonly ownerVerdict: string | null; readonly ownerNote: string | null }
type DecisionRow = {
  readonly modelId: string
  readonly reasoning: string
  readonly decidedAt: string
}

const caseShape = benchPush.shape.cases.unwrap().element
const modelShape = benchPush.shape.models.unwrap().element
const shownShape = comparison.shape.cases.unwrap().element.shape.results.valueType

/** "2509" before "2511", and 9 before 10. */
const byLabel = (left: BenchModel, right: BenchModel): number =>
  left.label.localeCompare(right.label, 'en', { numeric: true })

const readCase = ({ told }: Told) => caseShape.parse(JSON.parse(told))
const readModel = ({ told }: Told) => modelShape.parse(JSON.parse(told))
const readResult = ({ told, ownerVerdict, ownerNote }: ResultRow): ShownResult =>
  shownShape.parse({
    ...JSON.parse(told),
    owner: { verdict: ownerVerdict, note: ownerNote },
  })

/** The cases of the newest version of a mode. */
const NEWEST = `SELECT id, sortOrder, told FROM pictureBenchCase
  WHERE mode = ?1 AND version = (
    SELECT version FROM pictureBenchCase WHERE mode = ?1
    ORDER BY CAST(substr(version, 2) AS INTEGER) DESC LIMIT 1)`

export type Asked = {
  readonly mode: BenchMode
  readonly reference: string | null
  readonly other: string | null
  /** Whether the reader may open the cases. */
  readonly opensCases: boolean
  readonly chosen: Comparison['chosen']
}

/** How every model stands in a mode, and two of them case by case. */
const compare = async (
  database: Database,
  { mode, reference, other, opensCases, chosen }: Asked,
): Promise<Comparison> => {
  const [cases, models, results, decisions] = await Promise.all([
    database.prepare(`${NEWEST} ORDER BY sortOrder, id`).bind(mode).all<Told>(),
    database
      .prepare(
        `SELECT told FROM pictureBenchModel
         WHERE EXISTS (SELECT 1 FROM json_each(told, '$.modes') WHERE value = ?1)`,
      )
      .bind(mode)
      .all<Told>(),
    database
      .prepare(
        `SELECT told, ownerVerdict, ownerNote FROM pictureBenchResult
         WHERE caseId IN (SELECT id FROM (${NEWEST}))`,
      )
      .bind(mode)
      .all<ResultRow>(),
    database
      .prepare('SELECT modelId, reasoning, decidedAt FROM pictureBenchDecision WHERE mode = ?1')
      .bind(mode)
      .all<DecisionRow>(),
  ])
  const byModel = Map.groupBy(results.results.map(readResult), ({ modelId }) => modelId)
  const standing = models.results
    .map(readModel)
    .map((model) => ({ ...model, standing: standingOf(byModel.get(model.id) ?? []) }))
    .toSorted(byLabel)
  const decision = decisions.results[0] ?? null
  const pair = pairOf(
    standing,
    { reference, other },
    { chosen: chosen?.modelId ?? null, recommended: decision?.modelId ?? null },
  )
  const compared = [pair.reference, pair.other].flatMap((id) => byModel.get(id ?? '') ?? [])
  return {
    mode,
    caseCount: cases.results.length,
    models: standing,
    chosen,
    recommended: decision && { ...decision, reasoning: opensCases ? decision.reasoning : null },
    pair,
    cases: opensCases
      ? cases.results.map(readCase).map((one) => ({
          ...one,
          results: Object.fromEntries(
            compared.filter(({ caseId }) => caseId === one.id).map((own) => [own.modelId, own]),
          ),
        }))
      : null,
  }
}

/** Every model that was brought in, by name. */
const listModels = async (database: Database): Promise<readonly BenchModel[]> => {
  const { results } = await database.prepare('SELECT told FROM pictureBenchModel').all<Told>()
  return results.map(readModel).toSorted(byLabel)
}

const known = async (database: Database): Promise<BenchKnown> => {
  const [cases, models] = await Promise.all([
    database.prepare('SELECT told FROM pictureBenchCase').all<Told>(),
    database.prepare('SELECT told FROM pictureBenchModel').all<Told>(),
  ])
  return {
    modeOfCase: new Map(cases.results.map(readCase).map(({ id, mode }) => [id, mode])),
    models: new Map(models.results.map(readModel).map((model) => [model.id, model])),
  }
}

/**
 * Each row takes the place of the one with its name. An older run never takes the place of a newer one, and what the
 * owner said stays with the run it was said of.
 */
const bring = async (
  database: Database,
  { cases, models, results, decisions }: BenchPush,
): Promise<void> => {
  await database.batch([
    database
      .prepare(
        `INSERT INTO pictureBenchCase (id, version, mode, sortOrder, told)
         SELECT value ->> 'id', value ->> 'version', value ->> 'mode', value ->> 'sortOrder', value
         FROM json_each(?1) WHERE true
         ON CONFLICT (id) DO UPDATE SET version = excluded.version, mode = excluded.mode,
           sortOrder = excluded.sortOrder, told = excluded.told`,
      )
      .bind(JSON.stringify(cases)),
    database
      .prepare(
        `INSERT INTO pictureBenchModel (id, sortOrder, told)
         SELECT value ->> 'id', value ->> 'sortOrder', value FROM json_each(?1) WHERE true
         ON CONFLICT (id) DO UPDATE SET sortOrder = excluded.sortOrder, told = excluded.told`,
      )
      .bind(JSON.stringify(models)),
    database
      .prepare(
        `INSERT INTO pictureBenchResult (caseId, modelId, runAt, told)
         SELECT value ->> 'caseId', value ->> 'modelId', value ->> 'runAt', value
         FROM json_each(?1) WHERE true
         ON CONFLICT (caseId, modelId) DO UPDATE SET runAt = excluded.runAt, told = excluded.told,
           ownerVerdict = iif(excluded.runAt = runAt, ownerVerdict, NULL),
           ownerNote = iif(excluded.runAt = runAt, ownerNote, NULL)
         WHERE excluded.runAt >= runAt`,
      )
      .bind(JSON.stringify(results)),
    database
      .prepare(
        `INSERT INTO pictureBenchDecision (mode, modelId, reasoning, decidedAt)
         SELECT value ->> 'mode', value ->> 'modelId', value ->> 'reasoning', value ->> 'decidedAt'
         FROM json_each(?1) WHERE true
         ON CONFLICT (mode) DO UPDATE SET modelId = excluded.modelId,
           reasoning = excluded.reasoning, decidedAt = excluded.decidedAt`,
      )
      .bind(JSON.stringify(decisions)),
  ])
}

/** Keeps the owner's word on one run; false when there is no such run, or not any more. */
const say = async (
  database: Database,
  { caseId, modelId }: Pick<ShownResult, 'caseId' | 'modelId'>,
  { runAt, verdict, note }: OwnerSays,
): Promise<boolean> => {
  const { meta } = await database
    .prepare(
      `UPDATE pictureBenchResult SET ownerVerdict = ?4, ownerNote = ?5
       WHERE caseId = ?1 AND modelId = ?2 AND runAt = ?3`,
    )
    .bind(caseId, modelId, runAt, verdict, note)
    .run()
  return meta.changes > 0
}

const pictures = filesByBytes(`${PICTURE_BENCHMARK_FOLDER}/`, 'image')

export const PictureBenchmarkStore = { compare, listModels, known, bring, say, pictures } as const
