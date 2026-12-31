import { Sparkles } from 'lucide-react'
import { CastingWords } from '../casting/castingWords'
import { handsFree } from '../handsFree'
import type { SongFace } from './useSongFace'

/** The way on from songs that were turned down: others, from words that differ (audition.md, Music, The choice). */
export const NewSongs = ({ face }: { readonly face: SongFace }) => {
  const { line, turnedDown, mayChoose, asking, hasJudge } = face
  if (!mayChoose || turnedDown === 0 || (line !== null && !CastingWords.isOver(line))) return null
  return (
    <p className="new-songs">
      <span>{CastingWords.count(turnedDown, 'song')} turned down</span>
      <button
        type="button"
        className="cast-button"
        disabled={asking !== null}
        {...handsFree}
        onClick={face.castAnew}
      >
        <Sparkles aria-hidden /> {asking === 'cast' ? 'Asked' : 'Make new songs'}{' '}
        <small>{CastingWords.costOf('music', 1, hasJudge).takes}</small>
      </button>
    </p>
  )
}
