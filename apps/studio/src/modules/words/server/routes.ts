// Where Runa brings the words that Claude wrote (docs/specs/003-system-architecture/public-api.md, Words).
import { Hono } from 'hono'
import { z } from 'zod'
import { database } from '../../../server/db/database'
import { retryableD1 } from '../../../server/db/withD1Retry'
import type { StudioEnv } from '../../../server/env'
import { refuse } from '../../../server/errors'
import { defer } from '../../../server/shared/defer'
import { LONGEST_ANSWER } from '../../../shared/brainstorm/limits'
import { telemetry } from '../../../shared/telemetry'
import { Castings } from '../../audition/server/castings/castings'
import { runaRelayOf } from './runaRelay'
import { WordsTasks } from './wordsTasks'

const brought = z.union([
  z.strictObject({ answer: z.string().max(LONGEST_ANSWER) }),
  z.strictObject({ refused: z.string().max(500) }),
])

const BEARER = 'Bearer '

export const wordsRoutes = new Hono<{ Bindings: StudioEnv }>().post(
  '/tasks/:id/answer',
  async (context) => {
    const id = context.req.param('id')
    const runa = runaRelayOf(context.env)
    if (runa === null) return refuse(503, 'not_configured', 'Nobody writes words for this studio')
    const authorization = context.req.header('authorization') ?? ''
    const isHers =
      authorization.startsWith(BEARER) &&
      (await runa.keyHolds(id, authorization.slice(BEARER.length)))
    if (!isHers) return refuse(401, 'signed_out', 'The key is not the one of this task')
    const said = brought.safeParse(await context.req.json().catch(() => undefined))
    if (!said.success) return refuse(400, 'bad_request', z.prettifyError(said.error))
    const what =
      'answer' in said.data
        ? { state: 'answered' as const, answer: said.data.answer }
        : { state: 'refused' as const, answer: said.data.refused }
    const db = database(retryableD1(context.env.STUDIO_DB))
    const became = await WordsTasks.bring(db, id, what, new Date())
    telemetry.trace('words', 'words were brought', { task: id, state: what.state, became })
    if (became === 'unknown') return refuse(404, 'not_found', 'No such task')
    if (became === 'ended') return refuse(409, 'conflict', 'It was answered before')
    if (became === 'late') return refuse(410, 'gone', 'Nobody waits for it any more')
    // A casting goes on with its words; any other task has somebody who looks for them.
    defer(context, Castings.jobEnded(context.env, id))
    return context.json({ ok: true as const })
  },
)
