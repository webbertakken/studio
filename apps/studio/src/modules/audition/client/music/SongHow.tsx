import { handsFree } from '../handsFree'
import type { MusicDesk } from './musicDesk'

/** How a song is heard: under the game, as a player will, or by itself. */

const HOW = { game: 'Under the game', alone: 'The song alone' } as const

export const SongHow = ({ desk }: { readonly desk: MusicDesk }) => {
  const { isAlone } = desk.get()
  return (
    <fieldset className="more-three song-how" aria-label="How a song is heard">
      {(['game', 'alone'] as const).map((how) => {
        const isHere = isAlone === (how === 'alone')
        return (
          <button
            key={how}
            type="button"
            aria-pressed={isHere}
            {...handsFree}
            onClick={() => {
              if (!isHere) desk.changeHow()
            }}
          >
            {HOW[how]}
            {isHere ? null : <kbd aria-hidden>C</kbd>}
          </button>
        )
      })}
    </fieldset>
  )
}
