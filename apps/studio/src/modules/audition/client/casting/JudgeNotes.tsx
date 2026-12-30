import { Fragment } from 'react'
import type { CastingLine } from '../../../../shared/casting/castingApi'

/** What a judge said of a sound or a song: what it hears, what is met best and least, and what it would change. */

type Listed = CastingLine['shortlist'][number]
export type JudgeSaid = Pick<Listed, 'best' | 'worst' | 'heard' | 'change'>

/** A question a judge was asked, with what the right answer is. */
const answered = ({ ask, wants }: Listed['best'][number]): string =>
  `${ask} ${wants === 'yes' ? 'Yes.' : 'No.'}`

export const JudgeNotes = ({ said }: { readonly said: JudgeSaid }) => {
  const { best, worst, heard, change } = said
  const lines = [
    ['Hears', heard],
    ['Meets', best.length === 0 ? null : best.map(answered).join(' ')],
    ['Meets least', worst?.ask ?? null],
    ['Would change', change],
  ] as const
  return (
    <dl>
      {lines.map(([name, words]) =>
        words === null ? null : (
          <Fragment key={name}>
            <dt>{name}</dt>
            <dd>{words}</dd>
          </Fragment>
        ),
      )}
    </dl>
  )
}
