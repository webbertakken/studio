import { and, eq, sql } from 'drizzle-orm'
import type { z } from 'zod'
import { refuse } from '../../../../server/errors'
import type { askedCastings, BegunCastings } from '../../../../shared/casting/castingApi'
import { SoundBrief } from '../../../../shared/casting/soundBrief'
import { telemetry } from '../../../../shared/telemetry'
import { type GameRow, Games } from '../games'
import { auditionSound } from '../schema'
import { storedChoiceOf } from '../storedChoice'
import { Castings } from './castings'
import { CastingStore } from './castingStore'
import type { CastingWorld } from './castingWorld'
import { Steering } from './steering'

type Asked = z.infer<typeof askedCastings>

/** Begins a casting at each moment that was asked for (docs/specs/010-audition/castings.md, The brief). */
export const beginCastings = async (
  { db, now }: Pick<CastingWorld, 'db' | 'now'>,
  game: GameRow,
  startedBy: string,
  { moments, from, anew }: Asked,
): Promise<BegunCastings> => {
  const sheet = Games.sheetOf(game)
  const wanted = [...new Set(moments)]
  const chosen = new Map(
    (
      await db
        .select()
        .from(auditionSound)
        .where(
          and(
            eq(auditionSound.gameId, game.id),
            sql`${auditionSound.momentId} IN (SELECT value FROM json_each(${JSON.stringify(wanted)}))`,
          ),
        )
    ).map((row) => [row.momentId, storedChoiceOf(row)]),
  )
  const [wishes, refusals] = await Promise.all([
    Steering.wishes(db, game.id),
    Steering.refusals(db, game.id),
  ])
  const castings = wanted.map((momentId) => {
    const moment = sheet?.moments.find((one) => one.id === momentId)
    const brief =
      !sheet || moment === undefined
        ? null
        : SoundBrief.of(sheet, moment, {
            liked: chosen.get(momentId)?.pool.map((one) => one.name) ?? [],
            from: from ?? null,
            ...Steering.sinceOf(momentId, { wishes, refusals }),
          })
    if (brief === null) return refuse(404, 'not_found', `No moment ${momentId} with a sound`)
    return { id: crypto.randomUUID(), gameId: game.id, momentId, brief, startedBy }
  })
  if (anew)
    for (const { id, momentId } of await CastingStore.running(db, game.id))
      if (wanted.includes(momentId))
        await Castings.stop({ db, now }, id, { state: 'stopped', why: 'It was cast anew.' })
  const begun = await CastingStore.begin(db, castings, now)
  telemetry.trace('audition', 'castings were begun', { game: game.id, begun: begun.size })
  return {
    begun: castings.flatMap(({ id, momentId }) =>
      begun.has(id) ? [{ id, moment: momentId }] : [],
    ),
    running: castings.flatMap(({ id, momentId }) => (begun.has(id) ? [] : [momentId])),
  }
}
