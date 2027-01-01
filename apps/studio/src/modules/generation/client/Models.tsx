import { Link } from '@tanstack/react-router'
import { useState } from 'react'
import type { ApiResult } from '../../../client/api'
// Models (information-architecture.md, Jobs, Machines, Models, Settings): each role with its
// default model, where it runs and its price; the other models that can take the role are
// disclosed per role, and the owner makes one the default.
import { inView } from '../../../client/inView'
import { useNow } from '../../../client/time'
import { Pill, SectionHeading } from '../../../design/controls'
import { listedPriceUsd } from '../../../shared/hosted/prices'
import { PRODUCTION_ROUTES, type ProductionRoute, runnableIn } from '../../../shared/hosted/routes'
import { JUDGE_SUBJECTS } from '../../../shared/types/audioJudge'
import {
  MODEL_ROLES,
  type ModelRole,
  type ModelRolesView,
  modeOfRole,
} from '../../../shared/types/modelRoles'

const roleWords: Record<ModelRole, { readonly name: string; readonly does: string }> = {
  generate: { name: 'Make a picture', does: 'Makes a new picture from words.' },
  change: { name: 'Change a picture', does: 'Changes a picture as asked, keeping the rest.' },
  remove: { name: 'Remove a thing', does: 'Takes a marked thing out of a picture.' },
}

const providerWords: Record<string, string> = { bfl: 'Black Forest Labs', replicate: 'Replicate' }

const usd = new Intl.NumberFormat('en-GB', {
  style: 'currency',
  currency: 'USD',
  maximumFractionDigits: 3,
})

/** Where a model runs and what one run costs, in words. */
export const routeWords = (modelId: string, role: ModelRole, at: string): string => {
  const route: ProductionRoute | undefined = PRODUCTION_ROUTES[modelId]
  if (!route) return 'Not set up to run'
  if (route.kind === 'local') return 'On the team’s machines · free'
  const price = listedPriceUsd(modelId, modeOfRole(role), at)
  return `${providerWords[route.provider] ?? route.provider} · ${price > 0 ? `${usd.format(price)} a run` : 'price unknown'}`
}

/** The models the studio can run in a role, the default first. */
export const candidatesFor = (role: ModelRole, current: string | null): ReadonlyArray<string> =>
  Object.keys(PRODUCTION_ROUTES)
    .filter((modelId) => runnableIn(modelId, modeOfRole(role)))
    .toSorted((left, right) =>
      left === current ? -1 : right === current ? 1 : left.localeCompare(right),
    )

type ModelsProps = {
  readonly owner: boolean
  readonly defaults: Readonly<Record<ModelRole, string | null>>
  readonly judges: ModelRolesView['judges']
  readonly setDefault: (role: ModelRole, modelId: string) => Promise<ApiResult<unknown>>
  readonly onChanged: () => Promise<void>
  readonly now?: Date
}

const RoleSection = ({
  role,
  current,
  owner,
  setDefault,
  onChanged,
  at,
}: {
  role: ModelRole
  current: string | null
  at: string
} & Pick<ModelsProps, 'owner' | 'setDefault' | 'onChanged'>) => {
  const [refusal, setRefusal] = useState<string | undefined>()
  const [busy, setBusy] = useState(false)
  const others = candidatesFor(role, current).filter((modelId) => modelId !== current)
  const choose = async (modelId: string) => {
    setBusy(true)
    const result = await setDefault(role, modelId)
    setBusy(false)
    setRefusal(result.ok ? undefined : result.error.error)
    if (result.ok) await onChanged()
  }
  const headingId = `role-${role}`
  return (
    <section aria-labelledby={headingId} className="model-role">
      <SectionHeading id={headingId}>{roleWords[role].name}</SectionHeading>
      <p className="quiet">{roleWords[role].does}</p>
      <ul className="rows">
        <li>
          <span className="row-text">
            <span>{current ?? 'No default yet'}</span>
            <span className="quiet type-label">
              {current ? `Default · ${routeWords(current, role, at)}` : 'Choose one below.'}
            </span>
          </span>
        </li>
      </ul>
      {others.length > 0 ? (
        <details className="model-others">
          <summary className="text-link">
            {others.length} other {others.length === 1 ? 'model' : 'models'}
          </summary>
          <ul className="rows">
            {others.map((modelId) => (
              <li key={modelId} {...inView('Model', modelId)}>
                <span className="row-text">
                  <span>{modelId}</span>
                  <span className="quiet type-label">{routeWords(modelId, role, at)}</span>
                </span>
                {owner ? (
                  <Pill variant="quiet" disabled={busy} onClick={() => void choose(modelId)}>
                    Make default
                  </Pill>
                ) : null}
              </li>
            ))}
          </ul>
        </details>
      ) : null}
      {refusal ? (
        <p className="row-refusal" role="alert">
          {refusal}
        </p>
      ) : null}
    </section>
  )
}

/** Who hears sounds and songs; the benchmark tells how well each candidate does. */
const Judges = ({ judges }: Pick<ModelsProps, 'judges'>) => (
  <section aria-labelledby="role-judge" className="model-role">
    <SectionHeading id="role-judge">Judge sounds and songs</SectionHeading>
    <p className="quiet">Hears what was made, and says how well each fits what it is for.</p>
    <ul className="rows">
      {JUDGE_SUBJECTS.map((subject) => {
        const current = judges[`judge_${subject}`]?.modelId
        return (
          <li key={subject}>
            <span className="row-text">
              <span>{current ?? 'No judge yet'}</span>
              <span className="quiet type-label">{subject === 'sound' ? 'Sounds' : 'Songs'}</span>
            </span>
          </li>
        )
      })}
    </ul>
    <Link to="/benchmarks" search={{ for: 'sound' }} className="text-link">
      How well the judges hear
    </Link>
  </section>
)

export const Models = ({
  owner,
  defaults,
  judges,
  setDefault,
  onChanged,
  now: givenNow,
}: ModelsProps) => {
  const now = useNow(givenNow)
  return (
    <div className="models column">
      {MODEL_ROLES.toSorted((left, right) => roleOrder(left) - roleOrder(right)).map((role) => (
        <RoleSection
          key={role}
          role={role}
          current={defaults[role]}
          owner={owner}
          setDefault={setDefault}
          onChanged={onChanged}
          at={now.toISOString()}
        />
      ))}
      <Judges judges={judges} />
    </div>
  )
}

const ROLE_ORDER: ReadonlyArray<ModelRole> = ['generate', 'change', 'remove']
const roleOrder = (role: ModelRole) => ROLE_ORDER.indexOf(role)
