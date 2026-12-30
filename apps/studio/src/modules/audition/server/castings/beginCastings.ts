import type { z } from 'zod'
import { refuse } from '../../../../server/errors'
import type { askedCastings, BegunCastings } from '../../../../shared/casting/castingApi'
import { CastingMatter } from '../../../../shared/casting/castingMatter'
import { telemetry } from '../../../../shared/telemetry'
import { type GameRow, Games } from '../games'
import { Castings } from './castings'
import { CastingStore, type NewCasting } from './castingStore'
import type { CastingWorld } from './castingWorld'
import { shelfOf } from './shelves'
import { Steering } from './steering'

type Asked = z.infer<typeof askedCastings>

const A = { sound: 'a sound', music: 'music' } as const

/** Begins a casting at each moment that was asked for (docs/specs/010-audition/castings.md, The brief). */
export const beginCastings = async (
  { db, now }: Pick<CastingWorld, 'db' | 'now'>,
  game: GameRow,
  startedBy: string,
  { subject, moments, from, anew }: Asked,
): Promise<BegunCastings> => {
  const sheet = Games.sheetOf(game)
  const wanted = [...new Set(moments)]
  const [wishes, refusals] = await Promise.all([
    Steering.wishes(db, game.id),
    Steering.refusals(db, game.id),
  ])
  const chosen = await shelfOf(subject).chosen(db, game.id, wanted)
  const castings = wanted.map((momentId): NewCasting => {
    const moment = sheet?.moments.find((one) => one.id === momentId)
    const matter =
      !sheet || moment === undefined
        ? null
        : CastingMatter.of(
            subject,
            { sheet, moment },
            {
              liked: chosen.get(momentId)?.map(({ name }) => name) ?? [],
              from: from ?? null,
              ...Steering.sinceOf({ momentId, subject }, { wishes, refusals }),
            },
          )
    if (matter === null) return refuse(404, 'not_found', `No moment ${momentId} with ${A[subject]}`)
    return { id: crypto.randomUUID(), gameId: game.id, momentId, startedBy, ...matter }
  })
  if (anew)
    for (const running of await CastingStore.running(db, game.id))
      if (running.subject === subject && wanted.includes(running.momentId))
        await Castings.stop({ db, now }, running.id, { state: 'stopped', why: 'It was cast anew.' })
  const begun = await CastingStore.begin(db, castings, now)
  telemetry.trace('audition', 'castings were begun', { game: game.id, begun: begun.size })
  return {
    begun: castings.flatMap(({ id, momentId }) =>
      begun.has(id) ? [{ id, moment: momentId }] : [],
    ),
    running: castings.flatMap(({ id, momentId }) => (begun.has(id) ? [] : [momentId])),
  }
}
