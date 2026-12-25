import { useEffect, useSyncExternalStore } from 'react'
import type { ChosenSound } from '../../../../shared/audition/auditionApi'
import { handsFree } from '../handsFree'
import { Lanes } from './Lanes'
import { RoundFilm } from './RoundFilm'
import type { RoundPlayer } from './roundPlayer'
import { RoundWords } from './roundWords'

/**
 * A whole round, large (docs/specs/010-audition/audition.md, The round): its film with a ring where each sound comes
 * from, every moment as a row beside it, and a step into the moment that bothers a person.
 */

type Props = {
  readonly player: RoundPlayer
  readonly film: string
  /** Who says the lines, as the sheet calls the voice. */
  readonly narrator: string | undefined
  readonly choiceAt: (moment: string) => ChosenSound
  readonly mayChoose: boolean
  readonly onStepIn: () => void
}

export const RoundDesk = (props: Props) => {
  const { player, film, narrator, choiceAt, mayChoose, onStepIn } = props
  const { isToday } = useSyncExternalStore(player.listen, player.get)
  useEffect(() => {
    void player.open()
  }, [player])

  const { round } = player
  const at = player.here()
  const here = round.sounds.find(({ moment }) => moment.id === at)?.moment ?? null
  const nameOf = (moment: string) =>
    round.sounds.find((one) => one.moment.id === moment)?.moment.name ?? ''

  return (
    <section className="round" aria-label={round.name}>
      <header className="row-head">
        <h2>{round.name}</h2>
        <p>{RoundWords.metaOf(round)}</p>
      </header>
      <div className="round-stage">
        <RoundFilm player={player} film={film} nameOf={nameOf} narrator={narrator} />
        <div className="round-hand" data-empty={here === null || undefined}>
          <div>
            <h3>{here?.name ?? 'Nothing heard yet'}</h3>
            <p>
              {here === null
                ? 'Play the round, or press a place in it.'
                : RoundWords.heardAt(choiceAt(here.id), here.sound?.now !== undefined, isToday)}
            </p>
          </div>
          <button
            type="button"
            className="round-in"
            data-primary={here !== null || undefined}
            disabled={here === null}
            {...handsFree}
            onClick={onStepIn}
          >
            {mayChoose ? 'Choose its sound' : 'Hear its sounds'}
            <kbd aria-hidden>Enter</kbd>
          </button>
        </div>
      </div>
      <Lanes player={player} choiceAt={choiceAt} narrator={narrator} />
    </section>
  )
}
