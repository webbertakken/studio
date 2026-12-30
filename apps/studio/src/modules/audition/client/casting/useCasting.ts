import { useEffect, useState, useSyncExternalStore } from 'react'
import { z } from 'zod'
import type { OpenGame, Take } from '../../../../shared/audition/auditionApi'
import { THIRTY } from '../../../../shared/audition/soundChoice'
import type { CastingLine } from '../../../../shared/casting/castingApi'
import { SOUND_MODEL_ID } from '../../../../shared/types/sound'
import type { AuditionClient } from '../auditionClient'
import { keptIn } from '../keptIn'
import { after } from '../pageWorld'
import { type Board, createSoundsDesk, type DeskWorld, type SoundsDesk } from '../soundsDesk'
import { type CastingDesk, createCastingDesk } from './castingDesk'
import { CastingWords } from './castingWords'
import { createMoreHearings, type MoreHearings } from './moreHearings'
import { TheTen } from './theTen'

/** Joins the castings of a game to its sounds: what they found can be heard, kept and turned down like any other. */

/** A sound of a casting as the page of its game keeps a take. */
const takeOf = ({ file, name, prompt }: Pick<Take, 'file' | 'name' | 'prompt'>): Take => ({
  file,
  name,
  prompt,
  place: THIRTY,
  model: SOUND_MODEL_ID,
  seed: null,
})

const filesOf = (line: CastingLine): readonly string[] => TheTen.mixed(line).map(({ file }) => file)

/** What castings put on the page at a moment; null while they found nothing there, so that the thirty stand alone. */
const boardOf = (casting: CastingDesk, moment: string, hasThirty: boolean): Board | null => {
  const { newest, earlier, back } = casting.get()
  const line = newest[moment]
  const board = {
    ten: line === undefined ? [] : filesOf(line),
    earlier: (earlier[moment] ?? []).map((one) => ({ id: one.id, files: filesOf(one) })),
    back: back[moment] ?? [],
    hasThirty,
  }
  return board.ten.length + board.earlier.length + board.back.length === 0 ? null : board
}

export type Desks = {
  readonly desk: SoundsDesk
  readonly casting: CastingDesk
  /** Takes the thirty from before out at a moment, or folds them away for null. */
  readonly foldThirty: (moment: string | null) => void
  /** What a judge said of the rows of ten that were made here. */
  readonly hearings: MoreHearings
  /** Learns a take that a casting left out, so that it can be heard. */
  readonly learnLeft: (take: Pick<Take, 'file' | 'name' | 'prompt'>) => void
}

const hearingIds = z.record(z.string(), z.string())
/** Where the hearings of this browser's rows are found; one that keeps nothing loses them with the page. */
const keptHearings = (key: string) => {
  const kept = keptIn(key)
  return {
    read: () => hearingIds.safeParse(kept.read()).data ?? {},
    write: kept.write,
  }
}

const isSeen = () => document.visibilityState === 'visible'

const openDesks = (
  game: OpenGame,
  first: Parameters<typeof createCastingDesk>[0],
  client: AuditionClient,
  world: Omit<DeskWorld, 'board'>,
): Desks => {
  const calls = client.castings(game.game.id)
  let thirtyAt: string | null = null
  const seen = new WeakSet<CastingLine>()
  const casting: CastingDesk = createCastingDesk(first, {
    calls,
    say: (notice) => desk.say(notice),
    did: (at, back) => desk.did(at, back),
    nameOf: (id) => desk.moments.find((one) => one.id === id)?.name ?? id,
    now: () => performance.now(),
    clock: () => new Date(),
    after,
    isSeen,
    onSeen: (told) => {
      document.addEventListener('visibilitychange', told)
      window.addEventListener('online', told)
      return () => {
        document.removeEventListener('visibilitychange', told)
        window.removeEventListener('online', told)
      }
    },
  })
  const desk: SoundsDesk = createSoundsDesk(game, first.moment, {
    ...world,
    board: (at) => boardOf(casting, at, at === thirtyAt),
  })
  const learn = () => {
    const { newest, earlier } = casting.get()
    for (const line of [...Object.values(newest), ...Object.values(earlier).flat()]) {
      if (seen.has(line)) continue
      seen.add(line)
      desk.know(line.moment, line.shortlist.map(takeOf))
    }
  }
  learn()
  casting.listen(learn)
  const hearings = createMoreHearings({
    calls,
    kept: keptHearings(`audition.hearings.${game.game.id}`),
    after,
    isSeen,
  })
  return {
    desk,
    casting,
    hearings,
    foldThirty: (at) => {
      thirtyAt = at
    },
    learnLeft: (take) => desk.know(desk.get().moment, [takeOf(take)]),
  }
}

export const useDesks = (...opened: Parameters<typeof openDesks>): Desks => {
  const [desks] = useState(() => openDesks(...opened))
  useSyncExternalStore(desks.desk.listen, desks.desk.get)
  useSyncExternalStore(desks.casting.listen, desks.casting.get)
  useSyncExternalStore(desks.hearings.listen, desks.hearings.get)
  useEffect(() => desks.casting.start(), [desks])
  useEffect(() => {
    desks.hearings.open()
    return desks.hearings.leave
  }, [desks])
  return desks
}

/**
 * What was brought back before the page was opened: takes the game holds that no ten and no row of the moment has, and
 * that its casting names among those it left out. Only then is the whole casting asked for.
 */
export const useBroughtBack = ({ desk, casting }: Desks) => {
  // Of one that ended while the page is open, what left the ten is still known here, and was never brought back.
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
  const known = earlier[moment]
  const whole = line === undefined ? undefined : wholes[line.id]
  const isToAsk =
    line !== undefined &&
    known !== undefined &&
    back[moment] === undefined &&
    endedBefore.has(line.id)
  useEffect(() => {
    if (!isToAsk) return
    const shown = new Set(
      [line, ...known].flatMap(({ shortlist }) => shortlist.map(({ file }) => file)),
    )
    for (const { take } of desk.choiceAt(moment).more) shown.add(take)
    const loose = desk
      .takesAt(moment)
      .filter(({ place, file }) => place >= THIRTY && !shown.has(file))
      .map(({ file }) => file)
    if (loose.length > 0 && whole === undefined) {
      void casting.lookWhole(line.id)
      return
    }
    const left = new Set(
      (whole?.takes ?? []).filter((one) => !one.isListed).map(({ file }) => file),
    )
    casting.putBack(
      moment,
      loose.filter((file) => left.has(file)),
    )
  }, [isToAsk, whole, line, known, moment, casting, desk])
}
