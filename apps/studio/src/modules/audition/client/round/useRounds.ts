import { useEffect, useMemo, useState } from 'react'
import type { OpenGame } from '../../../../shared/audition/auditionApi'
import type { CueSheet } from '../../../../shared/audition/cueSheet'
import { Script } from '../../../../shared/audition/scriptChoice'
import type { Command } from '../keys'
import type { SoundsDesk } from '../soundsDesk'
import type { SoundShelf } from '../soundShelf'
import { createRoundEars } from './roundEars'
import { RoundPlan } from './roundPlan'
import { createRoundPlayer, type RoundPlayer } from './roundPlayer'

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

const nextFrame = (run: () => void) => {
  const frame = requestAnimationFrame(run)
  return () => cancelAnimationFrame(frame)
}

/** Every line of the game as it stands: written anew, said again or never said. */
const standingLines = ({ game, sheet }: Pick<World, 'game' | 'sheet'>) =>
  new Map(
    sheet.moments.map((moment) => [
      moment.id,
      Script.linesOf(moment, game.scripts[moment.id] ?? Script.none),
    ]),
  )

const createPlayers = ({ game, sheet, shelf, desk, urlOf }: World): readonly RoundPlayer[] => {
  const lines = standingLines({ game, sheet })
  return RoundPlan.of(sheet)
    .filter(({ film }) => game.files[film] !== undefined)
    .map((round) =>
      createRoundPlayer(round, {
        ears: createRoundEars(shelf),
        // A sheet names its files by their paths, a choice names its takes by their bytes.
        urlOf: (file) => urlOf(game.files[file] ?? file),
        poolAt: (moment) => desk.choiceAt(moment).pool,
        lineAt: (moment, line) => lines.get(moment)?.find((one) => one.id === line) ?? null,
        frame: nextFrame,
      }),
    )
}

export const useRounds = (world: World): Rounds => {
  const { game, desk, urlOf, onMoment, onLeave } = world
  const [players] = useState(() => createPlayers(world))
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
