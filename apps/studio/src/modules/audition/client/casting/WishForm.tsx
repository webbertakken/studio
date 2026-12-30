import { ArrowUp, Undo2 } from 'lucide-react'
import { type KeyboardEvent, type RefObject, useEffect, useRef, useState } from 'react'
import type { Wish } from '../../../../shared/casting/steering'
import type { JudgeSubject } from '../../../../shared/types/audioJudge'
import { handsFree } from '../handsFree'
import type { Asking } from './castingDesk'
import { CastingWords } from './castingWords'
import { SUBJECT_WORDS } from './subjectWords'

/**
 * The one place to say what is wanted (docs/specs/010-audition/audition.md, Saying what is wanted): a line at rest; as
 * he types it says for what, and has the judge's own words ready.
 */

export type Scope = 'all' | 'one' | 'game'
const scopeWords = (subject: JudgeSubject): Readonly<Record<Scope, string>> => ({
  all: SUBJECT_WORDS[subject].wishForAll,
  one: `This ${SUBJECT_WORDS[subject].one}`,
  game: 'The whole game',
})
const WORDS_MOST = 300
const WORDS_LEAST = 2

type Props = {
  readonly subject: JudgeSubject
  readonly field: RefObject<HTMLInputElement | null>
  /** What was typed so far: it stays while something else stands in the place of this form. */
  readonly text: string
  readonly onText: (text: string) => void
  /** Wishes that stand ready to press, from what the judge would change. */
  readonly ready: readonly string[]
  /** The name of the sound in hand, when new ones can begin from it. */
  readonly hand: string | null
  readonly isRunning: boolean
  readonly hasJudge: boolean
  readonly asking: Asking | null
  /** Asks; answers whether it was taken, so that words that were refused are not lost. */
  readonly onWish: (words: string, scope: Exclude<Scope, 'game'>) => Promise<boolean>
  readonly onGame: (words: string) => void
}

export const WishForm = (props: Props) => {
  const { subject, field, text, onText, ready, hand } = props
  const { isRunning, hasJudge, asking, onWish, onGame } = props
  const { wish: example, anew } = SUBJECT_WORDS[subject]
  const [asked, setScope] = useState<Scope>('all')
  const form = useRef<HTMLFormElement>(null)
  /** Where the focus was before he came here; Escape gives it back. */
  const cameFrom = useRef<HTMLElement>(null)
  const [isUsed, setUsed] = useState(false)
  const scope = asked === 'one' && hand === null ? 'all' : asked
  const words = text.trim()
  const isOpen = isUsed || words !== ''
  const scopes: readonly Scope[] = hand === null ? ['all', 'game'] : ['all', 'one', 'game']

  const send = async () => {
    if (words.length < WORDS_LEAST || asking !== null) return
    if (scope === 'game') {
      onGame(words)
      return
    }
    if (await onWish(words, scope)) {
      onText('')
      setUsed(false)
      field.current?.blur()
    }
  }
  // The focus is followed as it moves, so that a press on a suggestion does not close what it belongs to.
  useEffect(() => {
    const isHere = (one: EventTarget | null) =>
      one instanceof Node && form.current?.contains(one) === true
    const onFocus = ({ target, relatedTarget }: FocusEvent) => {
      setUsed(isHere(target))
      if (isHere(target) && !isHere(relatedTarget))
        cameFrom.current = relatedTarget instanceof HTMLElement ? relatedTarget : null
    }
    const onBlur = ({ relatedTarget }: FocusEvent) => {
      if (relatedTarget === null) setUsed(false)
    }
    document.addEventListener('focusin', onFocus)
    document.addEventListener('focusout', onBlur)
    return () => {
      document.removeEventListener('focusin', onFocus)
      document.removeEventListener('focusout', onBlur)
    }
  }, [])
  const onKeyDown = (event: KeyboardEvent) => {
    if (event.key !== 'Escape') return
    event.preventDefault()
    setUsed(false)
    field.current?.blur()
    if (cameFrom.current?.isConnected) cameFrom.current.focus({ preventScroll: true })
  }

  return (
    <form
      ref={form}
      className="wish"
      data-open={isOpen || undefined}
      onSubmit={(event) => {
        event.preventDefault()
        void send()
      }}
    >
      <div className="wish-well">
        <input
          ref={field}
          type="text"
          value={text}
          maxLength={WORDS_MOST}
          aria-label="Say what you want to hear instead"
          placeholder={`Say what you want: ${example}`}
          enterKeyHint="send"
          onKeyDown={onKeyDown}
          onChange={(event) => onText(event.target.value)}
        />
        <kbd aria-hidden>/</kbd>
        {words === '' ? null : (
          <button
            type="submit"
            className="cast-button"
            data-primary
            disabled={words.length < WORDS_LEAST || asking !== null}
          >
            <ArrowUp aria-hidden />
            {asking === 'wish' ? (
              'Asked'
            ) : scope === 'game' ? (
              'See what it means'
            ) : (
              <>
                {anew} <small>{CastingWords.costOf(subject, 1, hasJudge).takes}</small>
              </>
            )}
          </button>
        )}
      </div>
      {isOpen ? (
        <fieldset className="wish-scope">
          <legend className="visually-hidden">What it is for</legend>
          {scopes.map((one) => (
            <label key={one} data-on={scope === one || undefined}>
              <input
                type="radio"
                name="wish-scope"
                checked={scope === one}
                onChange={() => setScope(one)}
              />
              {scopeWords(subject)[one]}
            </label>
          ))}
        </fieldset>
      ) : null}
      {ready.length === 0 ? null : (
        <span className="wish-ready">
          {ready.map((one) => (
            <button
              key={one}
              type="button"
              className="chip"
              {...handsFree}
              onClick={() => {
                onText(words === '' ? one : `${words.replace(/[,\s]+$/u, '')}, ${one}`)
                field.current?.focus()
              }}
            >
              {one}
            </button>
          ))}
        </span>
      )}
      {isOpen && !hasJudge && scope !== 'game' ? (
        <p className="cast-quiet">No judge is chosen yet: nobody will have heard the new ones.</p>
      ) : null}
      {isOpen && isRunning && scope !== 'game' ? (
        <p className="cast-quiet">
          The casting that runs here ends. What it found stays under the new ones.
        </p>
      ) : null}
    </form>
  )
}

type StandingProps = {
  readonly subject: JudgeSubject
  readonly wishes: readonly Wish[]
  readonly mayChoose: boolean
  readonly hasJudge: boolean
  readonly onTakeBack: (wish: Wish) => void
  /** Casts the moment with what stands here now; null when its ten know of it already. */
  readonly onCast: (() => void) | null
}

/** What was asked for and still holds, each with a way back. */
export const StandingWishes = ({
  subject,
  wishes,
  mayChoose,
  hasJudge,
  onTakeBack,
  onCast,
}: StandingProps) => (
  <>
    {wishes.length === 0 ? null : (
      <ul className="wish-standing" aria-label="What was asked for">
        {wishes.map((wish) => (
          <li key={wish.id}>
            <span>
              <small>{wish.moment === null ? 'For the whole game' : 'Asked for'}</small>{' '}
              {wish.words}
            </span>
            {mayChoose ? (
              <button
                type="button"
                className="cast-icon"
                aria-label={`Take back: ${wish.words}`}
                title="Take back"
                {...handsFree}
                onClick={() => onTakeBack(wish)}
              >
                <Undo2 aria-hidden />
              </button>
            ) : null}
          </li>
        ))}
      </ul>
    )}
    {onCast === null || !mayChoose ? null : (
      <p className="wish-behind">
        {wishes.length === 0
          ? 'What these were cast with was taken back.'
          : `These ${SUBJECT_WORDS[subject].one}s were cast before you asked.`}{' '}
        <button type="button" className="cast-link" {...handsFree} onClick={onCast}>
          {SUBJECT_WORDS[subject].castAnew}
          {hasJudge ? '' : ', judged by nobody'}, {CastingWords.costOf(subject, 1, hasJudge).takes}
        </button>
      </p>
    )}
  </>
)
