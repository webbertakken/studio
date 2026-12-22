// Whose work the wall shows (information-architecture.md, Explore): everyone, me, or one of the team.
import { useId } from 'react'
import { type Member, personName } from '../../../shared/team'

export type Person = Pick<Member, 'id' | 'name' | 'email'>

export const MadeBy = ({
  people,
  me,
  maker,
  onMaker,
}: {
  people: ReadonlyArray<Person>
  me: string
  maker: string | undefined
  onMaker: (maker: string | undefined) => void
}) => {
  const groupName = useId()
  const others = people
    .filter((person) => person.id !== me)
    .toSorted((a, b) => personName(a).localeCompare(personName(b)))
  const own = people.find((person) => person.id === me)
  const choices = [
    { id: undefined, label: 'Everyone', initial: null },
    ...[...(own ? [own] : []), ...others].map((person) => ({
      id: person.id,
      label: person.id === me ? 'You' : personName(person),
      initial: personName(person).charAt(0).toUpperCase(),
    })),
  ]
  return (
    <div className="made-by" role="radiogroup" aria-label="Made by">
      {choices.map((choice) => (
        <label key={choice.id ?? 'everyone'} className="maker">
          <input
            type="radio"
            name={groupName}
            aria-label={choice.label}
            checked={maker === choice.id}
            onChange={() => onMaker(choice.id)}
          />
          <span className="maker-chip">
            {choice.initial ? (
              <span className="avatar" aria-hidden="true">
                {choice.initial}
              </span>
            ) : null}
            <span>{choice.label}</span>
          </span>
        </label>
      ))}
    </div>
  )
}
