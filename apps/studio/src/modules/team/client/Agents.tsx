// Agents, in Settings (information-architecture.md, Jobs, Machines, Models, Settings): an agent's
// sign-in waits here by its code (the CLI links to /agents?code=) for a person to let it in or
// turn it away; the tokens agents hold are rows a person revokes.
import { useState } from 'react'
import { type ApiResult, callDecoded } from '../../../client/api'
import { ago, useNow } from '../../../client/time'
import { Pill, SectionHeading } from '../../../design/controls'
import type { AgentLoginView, AgentTokenView } from '../../../shared/agentAccess/wire'
import {
  decodeAgentLoginView,
  decodeAgentTokenView,
} from '../../../shared/agentAccess/wireDecoders'
import { Codec } from '../../../shared/kernel'

const BASE = '/agents'

export const loadAgents = async () => {
  const [logins, tokens] = await Promise.all([
    callDecoded(`${BASE}/logins`, Codec.object({ logins: Codec.array(decodeAgentLoginView) })),
    callDecoded(`${BASE}/tokens`, Codec.object({ tokens: Codec.array(decodeAgentTokenView) })),
  ])
  if (!logins.ok) throw new Error(logins.error.error)
  if (!tokens.ok) throw new Error(tokens.error.error)
  return { logins: logins.value.logins, tokens: tokens.value.tokens }
}

export const agentsApi = {
  decide: (userCode: string, verdict: 'approve' | 'deny') =>
    callDecoded(
      `${BASE}/logins/by-code/${encodeURIComponent(userCode)}/${verdict}`,
      Codec.unknown,
      {
        method: 'POST',
      },
    ),
  revoke: (tokenId: string) =>
    callDecoded(`${BASE}/tokens/${tokenId}`, Codec.unknown, { method: 'DELETE' }),
} as const

export type AgentsApi = typeof agentsApi

type AgentsProps = {
  readonly logins: ReadonlyArray<AgentLoginView>
  readonly tokens: ReadonlyArray<AgentTokenView>
  /** The code the CLI linked to, shown first and marked. */
  readonly code?: string | undefined
  readonly api: AgentsApi
  readonly onChanged: () => Promise<void>
  readonly now?: Date
}

const useSettle = (onChanged: () => Promise<void>) => {
  const [refusal, setRefusal] = useState<string | undefined>()
  const [busy, setBusy] = useState(false)
  const settle = async (call: () => Promise<ApiResult<unknown>>) => {
    setBusy(true)
    const result = await call()
    setBusy(false)
    setRefusal(result.ok ? undefined : result.error.error)
    if (result.ok) await onChanged()
  }
  return { refusal, busy, settle }
}

const LoginRow = ({
  login,
  linked,
  api,
  onChanged,
  now,
}: { login: AgentLoginView; linked: boolean; now: Date } & Pick<
  AgentsProps,
  'api' | 'onChanged'
>) => {
  const { refusal, busy, settle } = useSettle(onChanged)
  return (
    <li data-linked={linked || undefined} aria-current={linked ? 'true' : undefined}>
      <span className="row-text">
        <span>
          {login.label} <span className="tabular quiet">{login.userCode}</span>
        </span>
        <span className="quiet type-label">
          {linked ? 'The code you followed · ' : ''}asked {ago(login.createdAt, now)}
        </span>
      </span>
      <span className="row-actions">
        <Pill
          variant="primary"
          disabled={busy}
          onClick={() => void settle(() => api.decide(login.userCode, 'approve'))}
        >
          Let it in
        </Pill>
        <Pill
          variant="quiet"
          disabled={busy}
          onClick={() => void settle(() => api.decide(login.userCode, 'deny'))}
        >
          Turn away
        </Pill>
      </span>
      {refusal ? (
        <p className="row-refusal" role="alert">
          {refusal}
        </p>
      ) : null}
    </li>
  )
}

const TokenRow = ({
  token,
  api,
  onChanged,
  now,
}: { token: AgentTokenView; now: Date } & Pick<AgentsProps, 'api' | 'onChanged'>) => {
  const { refusal, busy, settle } = useSettle(onChanged)
  return (
    <li>
      <span className="row-text">
        <span>{token.label}</span>
        <span className="quiet type-label">
          Since {ago(token.createdAt, now)} · last used{' '}
          {token.lastUsedAt ? ago(token.lastUsedAt, now) : 'never'}
        </span>
      </span>
      <Pill variant="quiet" disabled={busy} onClick={() => void settle(() => api.revoke(token.id))}>
        Revoke
      </Pill>
      {refusal ? (
        <p className="row-refusal" role="alert">
          {refusal}
        </p>
      ) : null}
    </li>
  )
}

export const Agents = ({ logins, tokens, code, api, onChanged, now: givenNow }: AgentsProps) => {
  const now = useNow(givenNow)
  const waiting = logins
    .filter((login) => login.status === 'pending')
    .toSorted((left, right) => Number(right.userCode === code) - Number(left.userCode === code))
  const live = tokens.filter((token) => token.revokedAt === null)
  const linkedGone = code !== undefined && !waiting.some((login) => login.userCode === code)
  return (
    <div className="agents column">
      <section aria-labelledby="agents-waiting">
        <SectionHeading id="agents-waiting">Waiting to sign in</SectionHeading>
        {linkedGone ? (
          <p className="row-refusal">
            Code {code} is not waiting any more: it was answered or it expired. Run the sign-in
            again.
          </p>
        ) : null}
        {waiting.length === 0 ? (
          <p className="empty-line">
            No agent is waiting. An agent signs in with <code>yarn studio auth login</code>.
          </p>
        ) : (
          <ul className="rows">
            {waiting.map((login) => (
              <LoginRow
                key={login.userCode}
                login={login}
                linked={login.userCode === code}
                api={api}
                onChanged={onChanged}
                now={now}
              />
            ))}
          </ul>
        )}
      </section>
      <section aria-labelledby="agents-tokens">
        <SectionHeading id="agents-tokens">Signed-in agents</SectionHeading>
        {live.length === 0 ? (
          <p className="empty-line">No agent holds a token.</p>
        ) : (
          <ul className="rows">
            {live.map((token) => (
              <TokenRow key={token.id} token={token} api={api} onChanged={onChanged} now={now} />
            ))}
          </ul>
        )}
      </section>
    </div>
  )
}
