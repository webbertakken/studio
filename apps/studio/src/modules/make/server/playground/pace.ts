/**
 * How fast the machines work now (docs/specs/009-generation/playground.md, "Pace"): how many runs wait, and how long
 * the newest runs of the asked models took once a machine had them.
 */
import { Hono } from 'hono'
import { Pace } from '../../../../shared/types/pace'
import type { PlaygroundApp } from './types'

/** A model's usual time is read from this many of its newest runs. */
const RUNS_READ = 11
/** More models than any mode of Make runs. */
const MODELS_MAX = 8

type FinishedRun = { readonly model: string; readonly seconds: number }

export const paceRoutes = new Hono<PlaygroundApp>().get('/pace', async (c) => {
  const models = [...new Set(c.req.queries('model') ?? [])]
  if (models.length > MODELS_MAX)
    return c.json({ error: `the pace of ${MODELS_MAX} models at most` }, 400)
  const database = c.env.STUDIO_DB
  const waits = database
    .prepare(
      "SELECT COUNT(*) AS count FROM (SELECT 1 FROM graphicsJobs WHERE status IN ('queued', 'pending') LIMIT ?)",
    )
    .bind(Pace.MOST_COUNTED)
  const finished = database.prepare(
    `SELECT model, (julianday(completedAt) - julianday(startedAt)) * 86400 AS seconds
     FROM graphicsJobs WHERE status = 'done' AND model = ? AND startedAt IS NOT NULL
     ORDER BY completedAt DESC LIMIT ?`,
  )
  const [waiting, runs] = await Promise.all([
    waits.first<{ count: number }>(),
    Promise.all(models.map((model) => finished.bind(model, RUNS_READ).all<FinishedRun>())),
  ])
  return c.json(
    Pace.of(
      waiting?.count ?? 0,
      runs.flatMap(({ results }) => results),
    ),
  )
})
