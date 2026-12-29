// Team, in Settings (information-architecture.md, Team): members and invites as hairline rows;
// only the owner sees the controls, and refusals are said in the row they belong to.
import { type FormEvent, useId, useState } from 'react'
import type { ApiResult } from '../../../client/api'
import { useSettle } from '../../../client/useSettle'
import { CopyPill, Pill, SectionHeading } from '../../../design/controls'
import { type Role, roles } from '../../../shared/roles'
import {
  type CreatedInvite,
  type Me,
  type Member,
  type OpenInvite,
  personName,
} from '../../../shared/team'
import type { TeamApi } from './teamApi'

const roleWords: Record<Role, string> = { owner: 'Owner', member: 'Member' }

const day = new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'long' })

/** What a refused change says, beside the row it belongs to. */
export const refusalWords = (result: ApiResult<unknown>): string | undefined => {
  if (result.ok) return undefined
  if (result.error.code === 'last_owner') {
    return 'The studio needs at least one owner. Make someone else an owner first.'
  }
  if (result.error.code === 'already_member') return 'That person is already a member.'
  return result.error.error
}

type TeamProps = {
  readonly me: Me
  readonly members: ReadonlyArray<Member>
  readonly invites: ReadonlyArray<OpenInvite>
  readonly api: TeamApi
  /** Fetches the team again after a change. */
  readonly onChanged: () => Promise<void>
}

const MemberRow = ({
  member,
  canEdit,
  api,
  onChanged,
}: { member: Member; canEdit: boolean } & Pick<TeamProps, 'api' | 'onChanged'>) => {
  const { refusal, busy, settle } = useSettle(onChanged, refusalWords)
  const [confirming, setConfirming] = useState(false)
  const remove = async () => {
    await settle(() => api.remove(member.id))
    setConfirming(false)
  }
  return (
    <li>
      <span className="row-text">
        <span>{personName(member)}</span>
        <span className="quiet type-label">{member.email}</span>
      </span>
      {canEdit ? (
        <span className="row-actions">
          <select
            className="field"
            aria-label={`Role of ${personName(member)}`}
            value={member.role}
            onChange={(event) => {
              const role = roles.find((candidate) => candidate === event.target.value)
              if (role) void settle(() => api.changeRole(member.id, role))
            }}
          >
            {roles.map((role) => (
              <option key={role} value={role}>
                {roleWords[role]}
              </option>
            ))}
          </select>
          {confirming ? null : (
            <Pill variant="quiet" onClick={() => setConfirming(true)}>
              Remove
            </Pill>
          )}
        </span>
      ) : (
        <span className="quiet">{roleWords[member.role]}</span>
      )}
      {confirming ? (
        <fieldset className="row-confirm">
          <legend className="visually-hidden">Remove {personName(member)}</legend>
          <span>
            Remove {personName(member)}? They are signed out everywhere; their work stays.
          </span>
          <Pill disabled={busy} onClick={() => void remove()}>
            Remove
          </Pill>
          <Pill variant="quiet" onClick={() => setConfirming(false)}>
            Keep
          </Pill>
        </fieldset>
      ) : null}
      {refusal ? (
        <p className="row-refusal" role="alert">
          {refusal}
        </p>
      ) : null}
    </li>
  )
}

const InviteForm = ({ api, onChanged }: Pick<TeamProps, 'api' | 'onChanged'>) => {
  const emailId = useId()
  const roleId = useId()
  const [email, setEmail] = useState('')
  const [role, setRole] = useState<Role>('member')
  const [created, setCreated] = useState<CreatedInvite | undefined>()
  const { refusal, busy, settle } = useSettle(onChanged, refusalWords)
  const submit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    void settle(
      () => api.invite(email, role),
      (invited) => {
        setCreated(invited)
        setEmail('')
      },
    )
  }
  return (
    <form className="invite-form" onSubmit={submit}>
      <label className="visually-hidden" htmlFor={emailId}>
        E-mail
      </label>
      <input
        id={emailId}
        className="field"
        type="email"
        required
        placeholder="name@example.com"
        value={email}
        onChange={(event) => setEmail(event.target.value)}
      />
      <label className="visually-hidden" htmlFor={roleId}>
        Role
      </label>
      <select
        id={roleId}
        className="field"
        value={role}
        onChange={(event) => setRole(event.target.value === 'owner' ? 'owner' : 'member')}
      >
        {roles.map((candidate) => (
          <option key={candidate} value={candidate}>
            {roleWords[candidate]}
          </option>
        ))}
      </select>
      <Pill type="submit" variant="primary" disabled={busy}>
        Invite
      </Pill>
      {refusal ? (
        <p className="row-refusal" role="alert">
          {refusal}
        </p>
      ) : null}
      {created ? (
        <output className="invite-link">
          <span>
            Invite link for {created.invite.email}, shown once:{' '}
            <code className="invite-link-url">{created.link}</code>
          </span>
          <CopyPill text={created.link}>Copy link</CopyPill>
        </output>
      ) : null}
    </form>
  )
}

const InviteRow = ({
  invite,
  canEdit,
  api,
  onChanged,
}: { invite: OpenInvite; canEdit: boolean } & Pick<TeamProps, 'api' | 'onChanged'>) => {
  const { refusal, busy, settle } = useSettle(onChanged, refusalWords)
  return (
    <li>
      <span className="row-text">
        <span>{invite.email}</span>
        <span className="quiet type-label">
          {roleWords[invite.role]} · invited by {invite.invitedBy} · until{' '}
          {day.format(invite.expiresAt)}
        </span>
      </span>
      {canEdit ? (
        <Pill
          variant="quiet"
          disabled={busy}
          aria-label={`Revoke the invite for ${invite.email}`}
          onClick={() => void settle(() => api.revoke(invite.id))}
        >
          Revoke
        </Pill>
      ) : null}
      {refusal ? (
        <p className="row-refusal" role="alert">
          {refusal}
        </p>
      ) : null}
    </li>
  )
}

export const Team = ({ me, members, invites, api, onChanged }: TeamProps) => {
  const isOwner = me.role === 'owner'
  return (
    <div className="team">
      <section aria-labelledby="team-members">
        <SectionHeading id="team-members">Members</SectionHeading>
        <ul className="rows">
          {members.map((member) => (
            <MemberRow
              key={member.id}
              member={member}
              canEdit={isOwner}
              api={api}
              onChanged={onChanged}
            />
          ))}
        </ul>
      </section>
      <section aria-labelledby="team-invites">
        <SectionHeading id="team-invites">Invites</SectionHeading>
        {isOwner ? <InviteForm api={api} onChanged={onChanged} /> : null}
        {invites.length === 0 ? (
          <p className="quiet">No open invites.</p>
        ) : (
          <ul className="rows">
            {invites.map((invite) => (
              <InviteRow
                key={invite.id}
                invite={invite}
                canEdit={isOwner}
                api={api}
                onChanged={onChanged}
              />
            ))}
          </ul>
        )}
      </section>
    </div>
  )
}
