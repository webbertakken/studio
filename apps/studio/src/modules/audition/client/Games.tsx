import { useId, useState } from 'react'
import { ago, useNow } from '../../../client/time'
import { Pill } from '../../../design/controls'
import type { GameLine } from '../../../shared/audition/auditionApi'
import { ShownKey } from './Access'
import type { AuditionClient } from './auditionClient'

/** The games a person may open, and for the studio's owner the way to add one (audition.md, Who may open a game). */

const MAY_WORDS = {
  owns: 'Yours',
  chooses: 'You may choose',
  listens: 'You may listen',
} as const satisfies Record<GameLine['may'], string>

type Props = {
  readonly games: readonly GameLine[]
  readonly mayAdd: boolean
  readonly client: Pick<AuditionClient, 'add'>
  readonly onOpen: (game: string) => void
  readonly onChanged: () => Promise<void>
  readonly now?: Date
}

const AddGame = ({ client, onChanged }: Pick<Props, 'client' | 'onChanged'>) => {
  const [name, setName] = useState('')
  const [key, setKey] = useState<string | null>(null)
  const [refusal, setRefusal] = useState<string | null>(null)
  const id = useId()
  const add = async () => {
    const added = await client.add(name.trim())
    setRefusal(added.ok ? null : added.error.error)
    if (!added.ok) return
    setKey(added.value.key)
    setName('')
    await onChanged()
  }
  return (
    <section className="aud-add">
      <form
        onSubmit={(event) => {
          event.preventDefault()
          void add()
        }}
      >
        <label htmlFor={id}>Add a game</label>
        <input
          id={id}
          className="field"
          placeholder="Its name"
          maxLength={90}
          value={name}
          onChange={(event) => setName(event.target.value)}
        />
        <Pill variant="primary" type="submit" disabled={name.trim() === ''}>
          Add
        </Pill>
      </form>
      {key === null ? null : <ShownKey value={key} />}
      {refusal === null ? null : (
        <p className="row-refusal" role="alert">
          {refusal}
        </p>
      )}
    </section>
  )
}

export const Games = ({ games, mayAdd, client, onOpen, onChanged, now: givenNow }: Props) => {
  const now = useNow(givenNow)
  return (
    <div className="aud-games">
      {games.length === 0 ? (
        <p className="type-headline">
          {mayAdd
            ? 'No game yet. Add one, and it gets a key of its own.'
            : 'No game is open to you.'}
        </p>
      ) : (
        <ul className="rows">
          {games.map(({ id, name, may, pushedAt }) => (
            <li key={id}>
              <span className="row-text">
                <span>{name}</span>
                <span className="quiet type-label">
                  {MAY_WORDS[may]} ·{' '}
                  {pushedAt === null ? 'has sent nothing yet' : `came in ${ago(pushedAt, now)}`}
                </span>
              </span>
              <span className="row-actions">
                <Pill variant="secondary" disabled={pushedAt === null} onClick={() => onOpen(id)}>
                  Open
                </Pill>
              </span>
            </li>
          ))}
        </ul>
      )}
      {mayAdd ? <AddGame client={client} onChanged={onChanged} /> : null}
    </div>
  )
}
