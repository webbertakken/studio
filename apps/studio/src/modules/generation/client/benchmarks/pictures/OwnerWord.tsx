// The owner's own word on a result: good or not good, and a note. A press on the one that is pressed takes it back.
import { ThumbsDown, ThumbsUp } from 'lucide-react'
import { type FormEvent, useId, useState } from 'react'
import { Chip, Pill } from '../../../../../design/controls'
import type {
  BenchVerdict,
  OwnerSaid,
} from '../../../../../shared/pictureBenchmark/pictureBenchmark'

const VERDICTS = [
  { verdict: 'pass', words: 'Good', Icon: ThumbsUp },
  { verdict: 'fail', words: 'Not good', Icon: ThumbsDown },
] as const satisfies readonly { verdict: BenchVerdict; words: string; Icon: typeof ThumbsUp }[]

type Props = {
  /** What is judged: "Petrel on The quay at low tide". */
  readonly of: string
  readonly said: OwnerSaid
  /** Whether it was kept. */
  readonly onSay: (said: OwnerSaid) => Promise<boolean>
}

export const OwnerWord = ({ of, said, onSay }: Props) => {
  const noteId = useId()
  const [typed, setTyped] = useState<string | null>(null)
  const keep = async (event: FormEvent) => {
    event.preventDefault()
    const note = typed?.trim() ?? ''
    // What was typed stays in the field until it is kept.
    if (await onSay({ ...said, note: note === '' ? null : note })) setTyped(null)
  }
  return (
    <fieldset className="pb-say" aria-label={`Your word on ${of}`}>
      {VERDICTS.map(({ verdict, words, Icon }) => (
        <Chip
          key={verdict}
          icon={Icon}
          aria-pressed={said.verdict === verdict}
          onClick={() =>
            void onSay({ ...said, verdict: said.verdict === verdict ? null : verdict })
          }
        >
          {words}
        </Chip>
      ))}
      {typed === null ? (
        <Pill variant="quiet" onClick={() => setTyped(said.note ?? '')}>
          {said.note === null ? 'Add a note' : 'Change the note'}
        </Pill>
      ) : (
        <form className="pb-note" onSubmit={(event) => void keep(event)}>
          <label className="visually-hidden" htmlFor={noteId}>
            Your note on {of}
          </label>
          <input
            id={noteId}
            className="field"
            // oxlint-disable-next-line jsx-a11y/no-autofocus -- it opens by a press that asks for it
            autoFocus
            maxLength={500}
            placeholder="What you saw"
            value={typed}
            onChange={(event) => setTyped(event.target.value)}
          />
          <Pill type="submit">Keep</Pill>
        </form>
      )}
      {typed === null && said.note !== null ? <p>{said.note}</p> : null}
    </fieldset>
  )
}
