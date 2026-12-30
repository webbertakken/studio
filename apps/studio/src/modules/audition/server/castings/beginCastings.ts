import type { z } from 'zod'
import { refuse } from '../../../../server/errors'
import type { askedCastings, BegunCastings } from '../../../../shared/casting/castingApi'
import { CastingMatter } from '../../../../shared/casting/castingMatter'
import type { FiledSong } from '../../../../shared/casting/castingWork'
import { telemetry } from '../../../../shared/telemetry'
import { JudgeLimits } from '../../../../shared/types/audioJudge'
import { type GameRow, Games } from '../games'
import { Songs } from '../music'
import { Castings } from './castings'
import { CastingStore, type NewCasting } from './castingStore'
import type { CastingWorld } from './castingWorld'
import { shelfOf } from './shelves'
import { Steering } from './steering'

type Asked = z.infer<typeof askedCastings>

const A = { sound: 'a sound', music: 'music' } as const

/** The songs a casting begins with: all that lie at its place, but for those a person turned down there. */
const heardFirst = (
  momentId: string,
  lying: readonly FiledSong[],
  refusals: Awaited<ReturnType<typeof Steering.refusals>>,
): readonly FiledSong[] => {
  const refused = new Set(refusals.filter((one) => one.moment === momentId).map(({ file }) => file))
  const songs = lying.filter(({ file }) => !refused.has(file))
  const most = JudgeLimits.takes.music
  if (songs.length === 0) return refuse(400, 'bad_request', `No song lies at ${momentId} yet`)
  if (songs.length > most)
    return refuse(
      400,
      'bad_request',
      `${songs.length} songs lie at ${momentId}, and one hearing holds ${most}: turn some down first`,
    )
  return songs
}

/** Begins a casting at each moment that was asked for (docs/specs/010-audition/castings.md, The brief). */
export const beginCastings = async (
  { db, now }: Pick<CastingWorld, 'db' | 'now'>,
  game: GameRow,
  startedBy: string,
  { subject, moments, from, filed, anew }: Asked,
): Promise<BegunCastings> => {
  if (filed && (subject !== 'music' || from !== undefined))
    return refuse(400, 'bad_request', 'Only a casting of songs begins with those that lie there')
  const sheet = Games.sheetOf(game)
  const wanted = [...new Set(moments)]
  const [wishes, refusals, lying] = await Promise.all([
    Steering.wishes(db, game.id),
    Steering.refusals(db, game.id),
    filed ? Songs.lying(db, game.id, wanted) : null,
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
    const begun = { id: crypto.randomUUID(), gameId: game.id, momentId, startedBy, ...matter }
    return lying === null
      ? begun
      : { ...begun, filed: heardFirst(momentId, lying.get(momentId) ?? [], refusals) }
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
