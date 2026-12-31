import { Lock } from 'lucide-react'
import { useRef, useState } from 'react'
import type { ApiResult } from '../../../client/api'
import { CopyPill, Pill } from '../../../design/controls'
import { type GamePerson, MAY, type May } from '../../../shared/audition/auditionApi'
import { type Member, personName } from '../../../shared/team'
import { ReportButton } from '../../reports/client/ReportEntry'
import type { AuditionClient } from './auditionClient'

/** Who may open a game, and its key (docs/specs/010-audition/audition.md, Who may open a game): for its owner alone. */

const MAY_WORDS = { listens: 'May listen', chooses: 'May choose' } as const satisfies Record<
  May,
  string
>

/** A game's key, once: only its hash is kept. */
export const ShownKey = ({ value }: { readonly value: string }) => (
  <div className="aud-key">
    <p>
      <b>The game’s key.</b> It is shown this once. Keep it where the game’s own command reads it.
    </p>
    <code>{value}</code>
    <CopyPill text={value}>Copy</CopyPill>
  </div>
)

type Props = {
  readonly game: string
  /** Who may open it as the page opens. */
  readonly given: readonly GamePerson[]
  readonly client: Pick<AuditionClient, 'people' | 'give' | 'withdraw' | 'rekey'>
  readonly team: () => Promise<ReadonlyArray<Member>>
}

const wordsFor = ({ length }: readonly GamePerson[]): string =>
  length === 0 ? 'Only you' : `You and ${length}`

export const Access = ({ game, given, client, team }: Props) => {
  const dialog = useRef<HTMLDialogElement>(null)
  const [people, setPeople] = useState(given)
  const [members, setMembers] = useState<ReadonlyArray<Member>>([])
  const [refusal, setRefusal] = useState<string | null>(null)
  const [key, setKey] = useState<string | null>(null)
  const [isAsking, setAsking] = useState(false)
  const [isMaking, setMaking] = useState(false)

  const load = async () => {
    const answer = await client.people(game)
    if (answer.ok) setPeople(answer.value.items)
    else setRefusal(answer.error.error)
  }

  const settle = async (call: Promise<ApiResult<unknown>>) => {
    const answer = await call
    setRefusal(answer.ok ? null : answer.error.error)
    await load()
  }
  const change = (member: string, may: string) => {
    const chosen = MAY.find((one) => one === may)
    void settle(chosen ? client.give(game, member, chosen) : client.withdraw(game, member))
  }
  const rekey = async () => {
    setMaking(true)
    const answer = await client.rekey(game)
    setMaking(false)
    setAsking(false)
    if (answer.ok) setKey(answer.value.key)
    else setRefusal(answer.error.error)
  }

  return (
    <>
      <button
        type="button"
        className="app-people"
        aria-label={wordsFor(people)}
        onClick={() => {
          dialog.current?.showModal()
          void team().then(setMembers, () => setRefusal('The team could not be read'))
        }}
      >
        <Lock aria-hidden />
        <span>{wordsFor(people)}</span>
      </button>
      <dialog
        ref={dialog}
        className="aud-dialog"
        aria-labelledby="aud-access"
        onClose={() => setKey(null)}
      >
        <div className="aud-dialog-head">
          <h2 id="aud-access">Who may open this game</h2>
          <ReportButton dialog="Who may open this game" />
        </div>
        <p className="quiet">
          To everybody else it does not exist: no list, no search, no file. Whoever was given the
          game under Games may open it here as well.
        </p>
        {members.some((member) => member.role !== 'owner') ? null : (
          <p>Nobody else is in the team yet.</p>
        )}
        <ul className="rows">
          {members
            .filter((member) => member.role !== 'owner')
            .map((member) => (
              <li key={member.id}>
                <span className="row-text">{personName(member)}</span>
                <select
                  className="field"
                  aria-label={`What ${personName(member)} may do`}
                  value={people.find((one) => one.id === member.id)?.may ?? ''}
                  onChange={(event) => change(member.id, event.target.value)}
                >
                  <option value="">Nothing</option>
                  {MAY.map((may) => (
                    <option key={may} value={may}>
                      {MAY_WORDS[may]}
                    </option>
                  ))}
                </select>
              </li>
            ))}
        </ul>
        {key === null ? null : <ShownKey value={key} />}
        {isAsking ? (
          <p>A new key ends the old one: the game cannot push until it has the new one.</p>
        ) : null}
        {refusal === null ? null : (
          <p className="row-refusal" role="alert">
            {refusal}
          </p>
        )}
        <div className="aud-dialog-foot">
          {isAsking ? (
            <Pill variant="primary" disabled={isMaking} onClick={() => void rekey()}>
              Make a new key
            </Pill>
          ) : (
            <Pill variant="quiet" onClick={() => setAsking(true)}>
              New key
            </Pill>
          )}
          <Pill variant="secondary" onClick={() => dialog.current?.close()}>
            Done
          </Pill>
        </div>
      </dialog>
    </>
  )
}
