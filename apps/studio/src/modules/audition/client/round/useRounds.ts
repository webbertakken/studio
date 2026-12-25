import { useEffect, useMemo, useState } from 'react'
import type { OpenGame } from '../../../../shared/audition/auditionApi'
import type { CueSheet } from '../../../../shared/audition/cueSheet'
import type { Command } from '../keys'
import type { SoundsDesk } from '../soundsDesk'
import type { SoundShelf } from '../soundShelf'
import { RoundPlan } from './roundPlan'
import type { RoundPlayer } from './roundPlayer'
import { createRoundPlayers } from './roundPlayers'

type World = {
  readonly game: OpenGame
  readonly sheet: CueSheet
  readonly shelf: SoundShelf
  readonly desk: SoundsDesk
  readonly urlOf: (file: string) => string
  /** The round that stands on the screen; none while a moment does. */
  readonly shown: string | undefined
  readonly onMoment: (moment: string) => void
  /** Closes the round, back to where it was opened from. */
  readonly onLeave: () => void
}

export type Rounds = {
  /** A player for each round that was filmed; it keeps its second while the person is at a moment. */
  readonly players: readonly RoundPlayer[]
  /** The one on the screen, with what the keys do in it. */
  readonly shown: {
    readonly player: RoundPlayer
    readonly film: string
    readonly commands: Readonly<Partial<Record<Command, () => void>>>
  } | null
}

export const useRounds = (world: World): Rounds => {
  const { game, sheet, desk, urlOf, onMoment, onLeave } = world
  const [players] = useState(() =>
    createRoundPlayers({
      ...world,
      rounds: RoundPlan.of(sheet),
      poolAt: (moment) => desk.choiceAt(moment).pool,
    }),
  )
  const player = players.find((one) => one.round.id === world.shown)
  const film = player === undefined ? undefined : game.files[player.round.film]

  useEffect(() => {
    if (player !== undefined) desk.leave()
  }, [desk, player])

  const commands = useMemo(
    () =>
      player === undefined
        ? {}
        : {
            back: () => player.step(-1),
            on: () => player.step(1),
            all: player.toggle,
            today: player.changeSides,
            settle: () => {
              const here = player.here()
              if (here !== null) onMoment(here)
            },
            round: onLeave,
          },
    [player, onMoment, onLeave],
  )
  return {
    players,
    shown:
      player === undefined || film === undefined ? null : { player, film: urlOf(film), commands },
  }
}
