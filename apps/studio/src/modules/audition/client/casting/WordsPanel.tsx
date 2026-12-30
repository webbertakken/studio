import { RotateCcw } from 'lucide-react'
import { type FormEvent, useId, useState } from 'react'
import type { SoundIdea } from '../../../../shared/audition/auditionApi'
import { SoundPrompt } from '../../../../shared/audition/soundPrompt'
import { handsFree } from '../handsFree'
import { Panel } from './Panel'
import { WordChanges } from './wordChanges'

/** What a sound was asked for with, and those words changed: by hand or by a wish, old and new side by side. */

type Props = {
  readonly sound: SoundIdea
  readonly mayChoose: boolean
  /** The words model is asked, or ten are asked for. */
  readonly isAsking: boolean
  /** Changes words by a wish; null when that failed, which the page says. */
  readonly onChange: (from: SoundIdea, wish: string) => Promise<string | null>
  readonly onTen: (prompt: string) => void
  readonly onClose: () => void
}

const WORDS_MOST = 1000

const Pieces = ({
  before,
  after,
  side,
}: Record<'before' | 'after', string> & { side: 'gone' | 'new' }) => (
  <p className="words-text">
    {WordChanges.between(before, after)
      .filter(({ kind }) => kind === 'same' || kind === side)
      .map(({ text, kind }, index) => {
        if (kind === 'same') return <span key={index}>{text}</span>
        return kind === 'gone' ? <del key={index}>{text}</del> : <ins key={index}>{text}</ins>
      })}
  </p>
)

export const WordsPanel = ({ sound, mayChoose, isAsking, onChange, onTen, onClose }: Props) => {
  const before = SoundPrompt.bare(sound.prompt)
  const [after, setAfter] = useState(before)
  const [wish, setWish] = useState('')
  const id = useId()
  const isSame = after.trim() === before.trim()

  const change = async (event: FormEvent) => {
    event.preventDefault()
    if (wish.trim().length < 2 || isAsking) return
    const changed = await onChange({ name: sound.name, prompt: after }, wish.trim())
    if (changed === null) return
    setAfter(SoundPrompt.bare(changed))
    setWish('')
  }

  if (!mayChoose)
    return (
      <Panel title={`The words of “${sound.name}”`} onClose={onClose}>
        <p className="words-text">{before}</p>
      </Panel>
    )
  return (
    <Panel title={`The words of “${sound.name}”`} onClose={onClose}>
      <form className="words-ask" onSubmit={(event) => void change(event)}>
        <label htmlFor={`${id}-wish`}>Change them by asking</label>
        <input
          id={`${id}-wish`}
          type="text"
          value={wish}
          maxLength={300}
          placeholder="make it wood, not glass"
          onChange={(event) => setWish(event.target.value)}
        />
        <button type="submit" className="cast-button" disabled={wish.trim().length < 2 || isAsking}>
          {isAsking ? 'Asked' : 'Change them'}
        </button>
      </form>
      <div className="words-pair">
        <div>
          <h4>As it was made</h4>
          <Pieces before={before} after={after} side="gone" />
        </div>
        <div>
          <h4>
            <label htmlFor={`${id}-new`}>New words</label>
            {isSame ? null : (
              <button
                type="button"
                className="cast-link"
                {...handsFree}
                onClick={() => setAfter(before)}
              >
                <RotateCcw aria-hidden /> As they were
              </button>
            )}
          </h4>
          <textarea
            id={`${id}-new`}
            value={after}
            maxLength={WORDS_MOST}
            rows={4}
            spellCheck={false}
            onChange={(event) => setAfter(event.target.value)}
          />
          {isSame ? (
            <p className="cast-quiet">Type in them, or ask above.</p>
          ) : (
            <Pieces before={before} after={after} side="new" />
          )}
        </div>
      </div>
      <footer>
        <button
          type="button"
          className="cast-button"
          data-primary
          disabled={isSame || isAsking || after.trim() === ''}
          {...handsFree}
          onClick={() => onTen(after.trim())}
        >
          Ten from the new words <small>about 1 min</small>
        </button>
      </footer>
    </Panel>
  )
}
