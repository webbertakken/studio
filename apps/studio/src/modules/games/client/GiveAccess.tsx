import { useId, useState } from 'react'
import { ago, useNow } from '../../../client/time'
import { useSettle } from '../../../client/useSettle'
import { Chip, CopyPill, Pill } from '../../../design/controls'
import type { Grant, House, Sheet } from '../../../shared/games/gamesApi'
import { type Member, personName } from '../../../shared/team'
import type { GamesClient } from './gamesClient'

/** Who may see and steer a game (docs/specs/011-games/games.md): the owner's own page. */

type Client = Pick<GamesClient, 'give' | 'withdraw' | 'addHouse' | 'rekey' | 'tieSheet'>

const MAY_WORDS = {
  looks: 'Look',
  steers: 'Look and steer',
} as const satisfies Record<Grant, string>

const ShownKey = ({ value }: { readonly value: string }) => (
  <output className="gm-key">
    <p>
      <b>Its key.</b> It is shown this once. Give it to the command that tells of its games.
    </p>
    <code>{value}</code>
    <CopyPill text={value}>Copy</CopyPill>
  </output>
)

type Option = { readonly value: string; readonly title: string; readonly about: string }

const Options = ({
  legend,
  options,
  value,
  onChange,
}: {
  readonly legend: string
  readonly options: readonly Option[]
  readonly value: string
  readonly onChange: (value: string) => void
}) => {
  const name = useId()
  return (
    <fieldset className="gm-options">
      <legend>{legend}</legend>
      {options.map((one) => (
        <label key={one.value} className="gm-option" aria-label={`${one.title}. ${one.about}`}>
          <input
            type="radio"
            name={name}
            value={one.value}
            checked={one.value === value}
            onChange={() => onChange(one.value)}
          />
          <span>
            <span className="gm-option-title">{one.title}</span>
            <span className="quiet type-label">{one.about}</span>
          </span>
        </label>
      ))}
    </fieldset>
  )
}

const GiveForm = ({
  house,
  members,
  client,
  onChanged,
}: {
  readonly house: House
  readonly members: readonly Member[]
  readonly client: Client
  readonly onChanged: () => Promise<void>
}) => {
  const [to, setTo] = useState('')
  const [which, setWhich] = useState('all')
  const [some, setSome] = useState<ReadonlySet<string>>(new Set())
  const [may, setMay] = useState<Grant>('looks')
  const { refusal, busy, settle } = useSettle(onChanged)
  const id = useId()
  const isReady = to !== '' && (which === 'all' || some.size > 0)
  const toggle = (game: string) =>
    setSome((games) =>
      games.has(game)
        ? new Set([...games].filter((one) => one !== game))
        : new Set([...games, game]),
    )
  const give = async () => {
    const games = which === 'all' ? [null] : [...some]
    for (const game of games)
      if (!(await settle(() => client.give(house.id, to, { may, game })))) return
    setTo('')
    setSome(new Set())
  }
  return (
    <form
      className="gm-give"
      onSubmit={(event) => {
        event.preventDefault()
        void give()
      }}
    >
      <label htmlFor={id}>To</label>
      <select id={id} className="field" value={to} onChange={(event) => setTo(event.target.value)}>
        <option value="">Choose a person</option>
        {members.map((member) => (
          <option key={member.id} value={member.id}>
            {personName(member)}
          </option>
        ))}
      </select>
      <Options
        legend="Which games"
        value={which}
        onChange={setWhich}
        options={[
          {
            value: 'all',
            title: `All games of ${house.name}`,
            about: 'Also those that come later. No other house.',
          },
          { value: 'some', title: 'Only some games', about: 'The ones you press here.' },
        ]}
      />
      {which === 'some' ? (
        <fieldset className="gm-some" aria-label="Games to give">
          {house.games.map((game) => (
            <Chip key={game.id} aria-pressed={some.has(game.id)} onClick={() => toggle(game.id)}>
              {game.name}
            </Chip>
          ))}
        </fieldset>
      ) : null}
      <Options
        legend="To do what"
        value={may}
        onChange={(value) => setMay(value === 'steers' ? 'steers' : 'looks')}
        options={[
          { value: 'looks', title: MAY_WORDS.looks, about: 'See what the agents make, and why.' },
          {
            value: 'steers',
            title: MAY_WORDS.steers,
            about: 'Put in a word as you do. The rest of the machine follows it.',
          },
        ]}
      />
      <Pill variant="primary" type="submit" disabled={!isReady || busy}>
        Give access
      </Pill>
      {refusal === undefined ? null : (
        <p className="row-refusal" role="alert">
          {refusal}
        </p>
      )}
    </form>
  )
}

/** Which cue sheets are of this house's games: whoever was given such a game may open its sheet in Audition. */
const Sheets = ({
  house,
  sheets,
  isBusy,
  onTie,
}: {
  readonly house: House
  readonly sheets: readonly Sheet[]
  readonly isBusy: boolean
  readonly onTie: (sheet: string, isTied: boolean) => void
}) =>
  sheets.length === 0 ? null : (
    <fieldset className="gm-sheets">
      <legend>Its sounds in Audition</legend>
      <p className="quiet type-label">
        Press the ones that belong to {house.name}. Whoever sees such a game may then hear it.
      </p>
      <div className="gm-some">
        {sheets.map(({ id, name, house: tied }) => (
          <Chip
            key={id}
            aria-pressed={tied === house.id}
            disabled={isBusy}
            onClick={() => onTie(id, tied !== house.id)}
          >
            {name}
          </Chip>
        ))}
      </div>
    </fieldset>
  )

const HouseSection = ({
  house,
  sheets,
  members,
  client,
  onChanged,
}: {
  readonly house: House
  readonly sheets: readonly Sheet[]
  readonly members: readonly Member[]
  readonly client: Client
  readonly onChanged: () => Promise<void>
}) => {
  const now = useNow()
  const [key, setKey] = useState<string | null>(null)
  const [isAsking, setAsking] = useState(false)
  const { refusal, busy, settle } = useSettle(onChanged)
  const gameName = (id: string | null) =>
    id === null
      ? `All games of ${house.name}`
      : (house.games.find((one) => one.id === id)?.name ?? 'A game that is no more')
  return (
    <section className="gm-house" aria-labelledby={`house-${house.id}`}>
      <div className="gm-head">
        <h2 id={`house-${house.id}`}>{house.name}</h2>
        <span className="quiet type-label">
          {house.heardAt === null
            ? 'has told nothing yet'
            : `${house.games.length} ${house.games.length === 1 ? 'game' : 'games'}, heard ${ago(house.heardAt, now)}`}
        </span>
      </div>
      {house.people.length === 0 ? (
        <p className="quiet">Nobody but you sees its games.</p>
      ) : (
        <ul className="rows">
          {house.people.map(({ id, name, game, may }) => (
            <li key={`${id}/${game}`}>
              <span className="row-text">
                <span>{name}</span>
                <span className="quiet type-label">
                  {gameName(game)} · {MAY_WORDS[may]}
                </span>
              </span>
              <span className="row-actions">
                <Pill
                  disabled={busy}
                  aria-label={`Take back ${gameName(game)} from ${name}`}
                  onClick={() => void settle(() => client.withdraw(house.id, id, game))}
                >
                  Take back
                </Pill>
              </span>
            </li>
          ))}
        </ul>
      )}
      {members.length === 0 ? (
        <p className="quiet">Nobody else is in the team yet. Invite somebody in Settings first.</p>
      ) : (
        <GiveForm house={house} members={members} client={client} onChanged={onChanged} />
      )}
      <Sheets
        house={house}
        sheets={sheets}
        isBusy={busy}
        onTie={(sheet, isTied) => void settle(() => client.tieSheet(house.id, sheet, isTied))}
      />
      {key === null ? null : <ShownKey value={key} />}
      {isAsking ? (
        <p>A new key ends the old one: its games tell nothing until they have the new one.</p>
      ) : null}
      <Pill
        variant="quiet"
        disabled={busy}
        onClick={() =>
          isAsking
            ? void settle(
                () => client.rekey(house.id),
                (made) => {
                  setKey(made.key)
                  setAsking(false)
                },
              )
            : setAsking(true)
        }
      >
        {isAsking ? 'Make the new key' : 'New key'}
      </Pill>
      {refusal === undefined ? null : (
        <p className="row-refusal" role="alert">
          {refusal}
        </p>
      )}
    </section>
  )
}

export const GiveAccess = ({
  houses,
  sheets,
  members,
  client,
  onChanged,
}: {
  readonly houses: readonly House[]
  readonly sheets: readonly Sheet[]
  readonly members: readonly Member[]
  readonly client: Client
  readonly onChanged: () => Promise<void>
}) => {
  const [name, setName] = useState('')
  const [key, setKey] = useState<string | null>(null)
  const { refusal, busy, settle } = useSettle(onChanged)
  const id = useId()
  return (
    <div className="games gm-access">
      <p className="gm-lead">
        Nobody but you sees a game until you give it. What you give a person, their agents have too.
      </p>
      {houses.map((house) => (
        <HouseSection
          key={house.id}
          house={house}
          sheets={sheets}
          members={members}
          client={client}
          onChanged={onChanged}
        />
      ))}
      <section className="gm-house">
        <form
          className="gm-add"
          onSubmit={(event) => {
            event.preventDefault()
            void settle(
              () => client.addHouse(name.trim()),
              (added) => {
                setKey(added.key)
                setName('')
              },
            )
          }}
        >
          <label htmlFor={id}>Add a house of games</label>
          <p className="quiet type-label">One key for all the games that it tells of.</p>
          <input
            id={id}
            className="field"
            placeholder="Its name"
            maxLength={60}
            value={name}
            onChange={(event) => setName(event.target.value)}
          />
          <Pill type="submit" disabled={busy || name.trim() === ''}>
            Add
          </Pill>
        </form>
        {key === null ? null : <ShownKey value={key} />}
        {refusal === undefined ? null : (
          <p className="row-refusal" role="alert">
            {refusal}
          </p>
        )}
      </section>
    </div>
  )
}
