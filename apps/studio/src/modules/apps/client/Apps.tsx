// Apps, in Settings (connected-apps.md, Registration): the owner adds an app by its origin, reads
// what it asks for, approves it, and later re-reads, disables, enables or removes it. A new signing
// secret is shown once, with Copy. Members read the approved apps.
import { type FormEvent, useId, useState } from 'react'
import type { ApiResult } from '../../../client/api'
import { Pill, SectionHeading } from '../../../design/controls'
import type { AppView } from '../../../shared/apps'
import type { Me, Member } from '../../../shared/team'
import type { AppsApi } from './appsApi'

const statusWords: Record<AppView['status'], string> = {
  pending: 'Waiting for approval',
  approved: 'Approved',
  disabled: 'Disabled',
}

const when = new Intl.DateTimeFormat('en-GB', {
  day: 'numeric',
  month: 'long',
  hour: '2-digit',
  minute: '2-digit',
})

/** What a refused change says, beside the app it belongs to. */
export const appRefusalWords = (result: ApiResult<unknown>): string | undefined => {
  if (result.ok) return undefined
  if (result.error.code === 'app_exists') return 'That app is already added.'
  if (result.error.code === 'bad_origin')
    return 'An app is added by its https origin, like https://studio-app.example.com.'
  if (result.error.code === 'invalid_manifest')
    return `Its manifest has problems:\n${result.error.error}`
  return result.error.error
}

type AppsProps = {
  readonly me: Me
  /** The team, for the owner to choose who may install an app. */
  readonly members: ReadonlyArray<Member>
  readonly apps: ReadonlyArray<AppView>
  readonly api: AppsApi
  readonly onChanged: () => Promise<void>
}

const SecretOnce = ({ secret, onDone }: { secret: string; onDone: () => void }) => {
  const [copied, setCopied] = useState(false)
  return (
    <output className="app-secret" aria-label="Signing secret">
      <p>
        The app’s signing secret. It verifies the studio’s deliveries; store it in the app now, it
        is shown only this once.
      </p>
      <code className="app-secret-value">{secret}</code>
      <span className="row-actions">
        <Pill
          variant="primary"
          onClick={() =>
            void navigator.clipboard.writeText(secret).then(
              () => setCopied(true),
              () => setCopied(false),
            )
          }
        >
          {copied ? 'Copied' : 'Copy secret'}
        </Pill>
        <Pill variant="quiet" onClick={onDone}>
          Done
        </Pill>
      </span>
    </output>
  )
}

/** The owner offers an approved app to people, one switch each; the owner needs no offer. */
const WhoMayInstall = ({
  app,
  members,
  busy,
  onChange,
}: {
  app: AppView
  members: AppsProps['members']
  busy: boolean
  onChange: (memberId: string, allowed: boolean) => void
}) => {
  const people = members.filter((person) => person.role !== 'owner')
  const allowed = new Set(app.allowedMembers ?? [])
  return (
    <fieldset className="app-offers" aria-label={`Who may install ${app.name}`}>
      <legend className="type-label">Who may install it</legend>
      {people.length === 0 ? (
        <p className="quiet type-label">Invite people to the team to offer it to them.</p>
      ) : (
        people.map((person) => (
          <label key={person.id} className="app-offer">
            <input
              className="switch"
              type="checkbox"
              role="switch"
              aria-checked={allowed.has(person.id)}
              checked={allowed.has(person.id)}
              disabled={busy}
              onChange={(event) => onChange(person.id, event.target.checked)}
            />
            {person.name}
          </label>
        ))
      )}
    </fieldset>
  )
}

const AppRow = ({
  app,
  owner,
  members,
  api,
  onChanged,
}: { app: AppView; owner: boolean } & Pick<AppsProps, 'api' | 'onChanged' | 'members'>) => {
  const [refusal, setRefusal] = useState<string | undefined>()
  const [secret, setSecret] = useState<string | undefined>()
  const [confirming, setConfirming] = useState(false)
  const [busy, setBusy] = useState(false)
  const settle = async <Value,>(
    call: () => Promise<ApiResult<Value>>,
    then?: (value: Value) => void,
  ) => {
    setBusy(true)
    const result = await call()
    setBusy(false)
    setRefusal(appRefusalWords(result))
    setConfirming(false)
    if (result.ok) {
      then?.(result.value)
      await onChanged()
    }
  }
  const asks = [...app.approvedScopes, ...app.pendingScopes]
  return (
    <li className="app-row">
      <span className="row-text">
        <span className="app-row-name">
          <img src={app.icon} alt="" width={20} height={20} className="app-icon" />
          {app.name}
        </span>
        <span className="quiet type-label">
          {app.origin} · {statusWords[app.status]}
        </span>
      </span>
      {owner ? (
        <span className="row-actions">
          {app.status === 'pending' || app.pendingScopes.length > 0 ? (
            <Pill
              variant="primary"
              disabled={busy}
              onClick={() =>
                void settle(
                  () => api.approve(app.id),
                  (value) => setSecret(value.secret ?? undefined),
                )
              }
            >
              {app.status === 'pending' ? 'Approve' : 'Approve new scopes'}
            </Pill>
          ) : null}
          <Pill
            variant="quiet"
            disabled={busy}
            onClick={() => void settle(() => api.reread(app.id))}
          >
            Read again
          </Pill>
          {app.status === 'disabled' ? (
            <Pill
              variant="quiet"
              disabled={busy}
              onClick={() => void settle(() => api.setEnabled(app.id, true))}
            >
              Enable
            </Pill>
          ) : app.status === 'approved' ? (
            <Pill
              variant="quiet"
              disabled={busy}
              onClick={() => void settle(() => api.setEnabled(app.id, false))}
            >
              Disable
            </Pill>
          ) : null}
          {confirming ? null : (
            <Pill variant="quiet" disabled={busy} onClick={() => setConfirming(true)}>
              Remove
            </Pill>
          )}
        </span>
      ) : null}
      {owner && app.status === 'approved' ? (
        <WhoMayInstall
          app={app}
          members={members}
          busy={busy}
          onChange={(memberId, allowed) =>
            void settle(() =>
              allowed ? api.allow(app.id, memberId) : api.withdraw(app.id, memberId),
            )
          }
        />
      ) : null}
      {owner ? (
        <details className="app-details">
          <summary className="text-link">What it asks for</summary>
          <dl className="app-facts">
            <dt>Entries</dt>
            <dd>{app.entries.map((entry) => entry.label).join(', ')}</dd>
            <dt>Scopes</dt>
            <dd>
              {asks.length === 0
                ? 'None'
                : asks
                    .map((scope) =>
                      app.pendingScopes.includes(scope) ? `${scope} (waiting)` : scope,
                    )
                    .join(', ')}
            </dd>
            <dt>Receives</dt>
            <dd>
              {app.destinations.length === 0
                ? 'Nothing'
                : app.destinations
                    .map((each) => `${each.label} (${each.kinds.join(', ')})`)
                    .join(', ')}
            </dd>
            <dt>Read</dt>
            <dd>{when.format(new Date(app.readAt))}</dd>
          </dl>
          {app.status === 'approved' ? (
            <Pill
              variant="quiet"
              disabled={busy}
              onClick={() =>
                void settle(
                  () => api.rotateSecret(app.id),
                  (value) => setSecret(value.secret),
                )
              }
            >
              New signing secret
            </Pill>
          ) : null}
        </details>
      ) : null}
      {app.readErrors ? (
        <p className="row-refusal">
          The last read failed; the last good manifest stays. {app.readErrors.join('; ')}
        </p>
      ) : null}
      {refusal ? (
        <p className="row-refusal" role="alert">
          {refusal}
        </p>
      ) : null}
      {secret ? <SecretOnce secret={secret} onDone={() => setSecret(undefined)} /> : null}
      {confirming ? (
        <fieldset className="row-confirm">
          <legend className="visually-hidden">Remove {app.name}</legend>
          <span>
            Remove {app.name}? Its entries leave the menu and its tokens stop working at once.
          </span>
          <span className="row-actions">
            <Pill variant="primary" onClick={() => void settle(() => api.remove(app.id))}>
              Remove
            </Pill>
            <Pill variant="quiet" onClick={() => setConfirming(false)}>
              Keep
            </Pill>
          </span>
        </fieldset>
      ) : null}
    </li>
  )
}

const AddApp = ({ api, onChanged }: Pick<AppsProps, 'api' | 'onChanged'>) => {
  const fieldId = useId()
  const [origin, setOrigin] = useState('')
  const [refusal, setRefusal] = useState<string | undefined>()
  const [busy, setBusy] = useState(false)
  const submit = async (event: FormEvent) => {
    event.preventDefault()
    setBusy(true)
    const result = await api.add(origin.trim())
    setBusy(false)
    setRefusal(appRefusalWords(result))
    if (result.ok) {
      setOrigin('')
      await onChanged()
    }
  }
  return (
    <form className="invite-form" onSubmit={(event) => void submit(event)}>
      <label htmlFor={fieldId} className="visually-hidden">
        App origin
      </label>
      <input
        id={fieldId}
        className="field"
        type="url"
        required
        placeholder="https://studio-app.example.com"
        value={origin}
        onChange={(event) => setOrigin(event.target.value)}
      />
      <Pill variant="primary" type="submit" disabled={busy}>
        Add app
      </Pill>
      {refusal ? (
        <p className="row-refusal" role="alert">
          {refusal}
        </p>
      ) : null}
    </form>
  )
}

export const Apps = ({ me, members, apps, api, onChanged }: AppsProps) => {
  const owner = me.role === 'owner'
  const headingId = useId()
  return (
    <section aria-labelledby={headingId} className="apps">
      <SectionHeading id={headingId}>Apps</SectionHeading>
      {apps.length === 0 ? (
        <p className="quiet">
          {owner
            ? 'No apps yet. Add one by its origin; it adds its tools here and receives approved work.'
            : 'No apps yet. The owner adds them.'}
        </p>
      ) : (
        <ul className="rows" aria-label="Apps">
          {apps.map((app) => (
            <AppRow
              key={app.id}
              app={app}
              owner={owner}
              members={members}
              api={api}
              onChanged={onChanged}
            />
          ))}
        </ul>
      )}
      {owner ? <AddApp api={api} onChanged={onChanged} /> : null}
    </section>
  )
}
