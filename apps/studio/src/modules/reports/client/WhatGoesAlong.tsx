import type { ErrorSaid } from '../../../shared/reports/reportsApi'
import type { Me } from '../../../shared/team'
import { personName } from '../../../shared/team'
import type { Facts } from './facts'

export type Along = Facts & { readonly errors: readonly ErrorSaid[] }

const countOf = ({ errors }: Along): string =>
  errors.length === 0
    ? ''
    : `, with ${errors.length === 1 ? 'the last error' : `the last ${errors.length} errors`}`

const time = new Intl.DateTimeFormat('en-GB', { timeStyle: 'medium' })

/** Everything that a report carries beside its words and its picture, as it is sent. */
export const WhatGoesAlong = ({ along, me }: { along: Along; me: Me | null }) => {
  const { version, page, context, errors } = along
  const rows = [
    ...(me ? [['You', `${personName(me)}, ${me.id}`] as const, ['Role', me.role] as const] : []),
    ['Release', version ?? 'the one that runs'] as const,
    ['Page', page] as const,
    ...context,
  ]
  return (
    <details className="report-along">
      <summary className="text-link">What goes along by itself{countOf(along)}</summary>
      <dl>
        {rows.map(([name, value]) => (
          <div key={name}>
            <dt>{name}</dt>
            <dd>{value}</dd>
          </div>
        ))}
      </dl>
      {errors.length > 0 ? (
        <>
          <h3 className="type-label">The last errors of this page</h3>
          <ol className="report-errors">
            {errors.map(({ at, said }, index) => (
              // Two can come at one moment with the same words; the list never changes while it is shown.
              <li key={index}>
                <time dateTime={at}>{time.format(new Date(at))}</time> {said}
              </li>
            ))}
          </ol>
        </>
      ) : null}
    </details>
  )
}
