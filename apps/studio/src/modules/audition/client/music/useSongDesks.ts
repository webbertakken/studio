import { useEffect, useState, useSyncExternalStore } from 'react'
import type { OpenGame } from '../../../../shared/audition/auditionApi'
import type { CueSheet } from '../../../../shared/audition/cueSheet'
import type { CastingLine, WholeCasting } from '../../../../shared/casting/castingApi'
import { CASTING_PLANS } from '../../../../shared/casting/castingPlan'
import type { AuditionClient } from '../auditionClient'
import { type CastingDesk, createCastingDesk } from '../casting/castingDesk'
import { CastingWords } from '../casting/castingWords'
import { SeenPage } from '../casting/seenPage'
import { after, fetchBytes } from '../pageWorld'
import { RoundPlan } from '../round/roundPlan'
import type { RoundPlayer } from '../round/roundPlayer'
import { createRoundPlayers } from '../round/roundPlayers'
import { createSoundShelf } from '../soundShelf'
import { createMusicDesk, type MusicDesk, type SongBoard } from './musicDesk'
import { createSongDeck, type SongVoices } from './songDeck'
import { createSongOrder, type SongOrder } from './songOrder'
import { keptSpots } from './songSpots'
import { SongTakes } from './songTakes'
import { createSongVoices } from './songVoices'

/** Joins the castings of a game to its songs: what they found can be heard, kept and turned down like any other. */

export type SongClient = Pick<AuditionClient, 'fileUrl' | 'chooseMusic' | 'open' | 'castings'>

export type SongDesks = {
  readonly desk: MusicDesk
  readonly casting: CastingDesk
  readonly order: SongOrder
  /** Whether a song came of a casting. */
  readonly isCast: (file: string) => boolean
  /** The filmed round a place is heard in, without its own music, which plays over it here. */
  readonly roundOf: (place: string) => RoundPlayer | null
}

type Asked = {
  readonly game: OpenGame
  readonly sheet: CueSheet
  readonly first: {
    readonly moment: string
    readonly lines: readonly CastingLine[]
    readonly hasJudge: boolean
  }
  readonly client: SongClient
  readonly urlOf: (file: string) => string
  readonly openVoices?: (() => SongVoices) | undefined
}

const { inFront } = CASTING_PLANS.music

const filesOf = ({ shortlist }: CastingLine): readonly string[] => shortlist.map(({ file }) => file)

/** What castings put at a place, in the order that stands on the page. */
const boardOf = (
  casting: CastingDesk,
  order: SongOrder,
  isCast: ReadonlySet<string>,
  place: string,
): SongBoard | null => {
  const { newest, earlier, back } = casting.get()
  const line = newest[place]
  if (line === undefined) return null
  return {
    shortlist: order.filesAt(place),
    inFront,
    back: back[place] ?? [],
    earlier: (earlier[place] ?? []).map((one) => ({ id: one.id, files: filesOf(one) })),
    isCast: (file) => isCast.has(file),
    isWhole: earlier[place] !== undefined,
  }
}

const openSongDesks = (asked: Asked): SongDesks => {
  const { game, sheet, first, client, urlOf, openVoices } = asked
  const { id } = game.game
  const shelf = createSoundShelf(fetchBytes)
  const rounds = RoundPlan.of(sheet)
  const players = createRoundPlayers({
    game,
    sheet,
    shelf,
    urlOf,
    loops: true,
    rounds: rounds.map((round) => ({ ...round, songs: [] })),
  })
  const roundOf = (place: string): RoundPlayer | null => {
    const own = rounds.find(({ songs }) => songs.some(({ moment }) => moment.id === place))
    return players.find(({ round }) => round.id === own?.id) ?? null
  }
  const order = createSongOrder()
  /** Every song that is known to have come of a casting. */
  const cast = new Set<string>()
  const casting: CastingDesk = createCastingDesk(
    { subject: 'music', ...first },
    {
      calls: client.castings(id, 'music'),
      say: (notice) => desk.say(notice),
      did: (at, back) => desk.did(at, back),
      nameOf: (at) => desk.places.find((one) => one.id === at)?.name ?? at,
      now: () => performance.now(),
      clock: () => new Date(),
      after,
      ...SeenPage,
    },
  )
  const desk: MusicDesk = createMusicDesk(game, first.moment, {
    deck: createSongDeck({
      voices: openVoices?.() ?? createSongVoices(shelf.context),
      urlOf,
      after,
    }),
    gameAt: roundOf,
    save: async (place, choice, revision) => {
      const kept = await client.chooseMusic(id, place, choice, revision)
      return kept.ok
        ? { ok: true, revision: kept.value.revision }
        : { ok: false, status: kept.status, why: kept.error.error }
    },
    look: async () => {
      const looked = await client.open(id)
      return looked.ok ? looked.value : null
    },
    spots: keptSpots(id),
    now: () => performance.now(),
    after,
    board: (place) => boardOf(casting, order, cast, place),
  })

  /** The shortlists whose songs were asked for because the page did not know them. */
  const asking = new Set<string>()
  const learn = () => {
    const { newest, earlier, wholes } = casting.get()
    for (const whole of Object.values(wholes)) {
      desk.know(whole.moment, SongTakes.songsOf(whole))
      for (const { file } of whole.takes) if (file !== null) cast.add(file)
    }
    for (const line of Object.values(earlier).flat())
      for (const file of filesOf(line)) cast.add(file)
    for (const line of Object.values(newest)) {
      const files = filesOf(line)
      for (const file of files) cast.add(file)
      const { place, hand } = desk.get()
      order.learn(line, line.moment === place && hand !== null)
      const key = `${line.id} ${files.join(' ')}`
      if (asking.has(key) || line.moment !== place || files.every((one) => desk.songOf(one)))
        continue
      asking.add(key)
      // A song's shape and its level stand with the takes of its casting alone.
      void casting
        .lookWhole(line.id)
        .then((whole) => (whole === null ? asking.delete(key) : undefined))
    }
  }
  learn()
  casting.listen(learn)
  let place = first.moment
  desk.listen(() => {
    if (desk.get().place === place) return
    place = desk.get().place
    learn()
  })
  return { desk, casting, order, roundOf, isCast: (file) => cast.has(file) }
}

export const useSongDesks = (asked: Asked): SongDesks => {
  const [desks] = useState(() => openSongDesks(asked))
  useSyncExternalStore(desks.desk.listen, desks.desk.get)
  useSyncExternalStore(desks.casting.listen, desks.casting.get)
  useSyncExternalStore(desks.order.listen, desks.order.get)
  useEffect(() => desks.casting.start(), [desks])
  return desks
}

/**
 * What was brought back before the page was opened: songs the game holds that no casting shows, and that the newest one
 * names among those it left out. Only then is all of that casting asked for.
 */
export const useSongsBroughtBack = ({ desk, casting }: SongDesks) => {
  const [endedBefore] = useState(
    () =>
      new Set(
        Object.values(casting.get().newest)
          .filter(CastingWords.isOver)
          .map(({ id }) => id),
      ),
  )
  const { moment, newest, earlier, back, wholes } = casting.get()
  const line = newest[moment]
  const whole: WholeCasting | undefined = line === undefined ? undefined : wholes[line.id]
  const isToAsk =
    line !== undefined &&
    earlier[moment] !== undefined &&
    back[moment] === undefined &&
    endedBefore.has(line.id)
  useEffect(() => {
    if (!isToAsk) return
    const loose = desk.heldAt(moment)
    const listed = new Set(filesOf(line))
    if (loose.every((file) => listed.has(file))) return
    if (whole === undefined) {
      void casting.lookWhole(line.id)
      return
    }
    const left = new Set(whole.takes.filter((one) => !one.isListed).map(({ file }) => file))
    casting.putBack(
      moment,
      loose.filter((file) => left.has(file)),
    )
  }, [isToAsk, whole, line, moment, casting, desk])
}
