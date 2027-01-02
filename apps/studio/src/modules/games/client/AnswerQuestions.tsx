import { X } from 'lucide-react'
import { type KeyboardEvent, useEffect, useId, useRef } from 'react'
import { Pill } from '../../../design/controls'
import type { Item } from '../../../shared/games/gamesApi'
import { ReportButton } from '../../reports/client/ReportEntry'
import { ANSWERED_WORDS, askedAt } from './answering'
import { useAnswering, type Walk } from './useAnswering'

/** What a game asks, one after the other (docs/specs/011-games/games.md, Questions). It covers the page, as a pair to play
 *  does, and an answer goes on to the next by itself. */

const Shown = ({
  item,
  urlOf,
}: {
  readonly item: Item
  readonly urlOf: (file: string) => string
}) => {
  const { pictures = [], words } = askedAt(item)?.result ?? {}
  return (
    <div className="gm-ask-stage">
      {pictures.length === 0 ? null : (
        <div className="gm-ask-pictures" key={item.id}>
          {pictures.map(({ file, alt = '' }, at) => (
            <img key={`${file}-${at}`} src={urlOf(file)} alt={alt} decoding="async" />
          ))}
        </div>
      )}
      {words === undefined ? null : <p className="gm-found">{words}</p>}
    </div>
  )
}

/** Each answer has the arrow that points to its button. */
const KEYS = { no: 'ArrowLeft', yes: 'ArrowRight' } as const

type Props = Walk & {
  readonly mayAnswer: boolean
  readonly onChanged: () => Promise<void>
  readonly onClose: () => void
}

export const AnswerQuestions = ({ mayAnswer, onChanged, onClose, ...walk }: Props) => {
  const { game, among, client } = walk
  const { item, stands, says, refusal, left, answer, undo, back, goOn, isHeard } =
    useAnswering(walk)
  const dialog = useRef<HTMLDialogElement>(null)
  const [titleId, questionId] = [useId(), useId()]
  const asks = askedAt(item)?.asks

  useEffect(() => {
    const element = dialog.current
    if (element && !element.open) element.showModal()
    return () => element?.close()
  }, [])

  const close = async () => {
    // What was refused is shown first; a second press leaves all the same.
    if (refusal === undefined && !(await isHeard())) return
    void onChanged()
    onClose()
  }
  const onKeyDown = (event: KeyboardEvent) => {
    // A report is written in a dialog of its own, which lies in this one.
    const isHere =
      event.target instanceof Element && event.target.closest('dialog') === dialog.current
    if (!isHere || !mayAnswer || event.repeat || event.altKey || event.shiftKey) return
    const isHeld = event.ctrlKey || event.metaKey
    if (isHeld && event.key.toLowerCase() === 'z') undo?.()
    else if (!isHeld && event.key === KEYS.no) answer(false)
    else if (!isHeld && event.key === KEYS.yes) answer(true)
    else return
    event.preventDefault()
  }

  return (
    <dialog
      ref={dialog}
      className="gm-play gm-ask"
      aria-labelledby={titleId}
      onKeyDown={onKeyDown}
      onCancel={(event) => {
        event.preventDefault()
        void close()
      }}
    >
      <div className="gm-play-head">
        <h2 id={titleId}>{item.name}</h2>
        <span className="gm-tally type-label">
          {among === 'not' ? `${left} to answer` : ANSWERED_WORDS[among]}
        </span>
        <ReportButton dialog="A question of a game" />
        <button
          type="button"
          className="gm-play-close"
          aria-label="Close"
          onClick={() => void close()}
        >
          <X aria-hidden="true" className="inline-icon" />
        </button>
      </div>
      <Shown item={item} urlOf={(file) => client.fileUrl(game, file)} />
      <div className="gm-play-foot">
        {asks ? (
          <>
            <p id={questionId} className="gm-ask-question">
              {asks.words}
            </p>
            <fieldset className="gm-ask-answers" aria-labelledby={questionId}>
              {(['no', 'yes'] as const).map((one) => (
                <button
                  key={one}
                  type="button"
                  disabled={!mayAnswer}
                  aria-pressed={stands === (one === 'yes')}
                  aria-keyshortcuts={KEYS[one]}
                  onClick={() => answer(one === 'yes')}
                >
                  {one === 'no' ? <kbd aria-hidden="true">←</kbd> : null}
                  {asks[one]}
                  {one === 'yes' ? <kbd aria-hidden="true">→</kbd> : null}
                </button>
              ))}
            </fieldset>
          </>
        ) : null}
        {refusal === undefined ? null : (
          <p className="row-refusal" role="alert">
            {refusal}
          </p>
        )}
        <div className="gm-play-presses">
          <Pill variant="quiet" disabled={!back} onClick={back}>
            Back
          </Pill>
          <Pill variant="quiet" disabled={!undo} onClick={undo}>
            Undo
          </Pill>
          <Pill variant="quiet" onClick={goOn}>
            Next
          </Pill>
        </div>
        <output className="gm-play-says">{says}</output>
      </div>
    </dialog>
  )
}
