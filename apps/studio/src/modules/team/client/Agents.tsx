// Agents, in Settings (information-architecture.md, Jobs, Machines, Models, Settings): an agent's
// sign-in waits here by its code (the CLI links to /agents?code=) for a person to let it in or
// turn it away; the tokens agents hold are rows a person revokes.
import { useId, useState } from 'react'
import { type ApiResult, callDecoded } from '../../../client/api'
import { ago, useNow } from '../../../client/time'
import { Pill, SectionHeading } from '../../../design/controls'
import type {
  AgentLoginStatus,
  AgentLoginView,
  AgentTokenView,
} from '../../../shared/agentAccess/wire'
import {
  decodeAgentLoginView,
  decodeAgentTokenView,
} from '../../../shared/agentAccess/wireDecoders'
import { Codec } from '../../../shared/kernel'

const BASE = '/agents'

/** The sign-in the CLI linked to, whatever became of it; null when no sign-in has that code. */
const loadLinked = async (code: string | undefined): Promise<AgentLoginView | null | undefined> => {
  if (code === undefined) return undefined
  const found = await callDecoded(
    `${BASE}/logins/by-code/${encodeURIComponent(code)}`,
    Codec.object({ login: decodeAgentLoginView }),
  )
  if (found.ok) return found.value.login
  if (found.status === 404) return null
  throw new Error(found.error.error)
}

export const loadAgents = async (code?: string) => {
  const [logins, tokens, linked] = await Promise.all([
    callDecoded(`${BASE}/logins`, Codec.object({ logins: Codec.array(decodeAgentLoginView) })),
    callDecoded(`${BASE}/tokens`, Codec.object({ tokens: Codec.array(decodeAgentTokenView) })),
    loadLinked(code),
  ])
  if (!logins.ok) throw new Error(logins.error.error)
  if (!tokens.ok) throw new Error(tokens.error.error)
  return { logins: logins.value.logins, tokens: tokens.value.tokens, linked }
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
  /** The sign-in with that code, whatever its status; null when there is none. */
  readonly linked?: AgentLoginView | null | undefined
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
          {linked ? 'The code you followed · ' : ''}asked {ago(login.createdAt, now)} from{' '}
          {login.askedFrom ?? 'an unknown place'}
        </span>
        <span className="quiet type-label">
          {linked
            ? 'It will act as you in the studio. Let it in only if you started it yourself just now.'
            : 'Not yours? Ignore it. To let it in, follow the link its sign-in printed.'}
        </span>
      </span>
      {linked ? (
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
      ) : null}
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

/** Opens the sign-in a CLI printed, by its code: the only way to Let it in, so no stranger's is one press away. */
const CodeForm = () => {
  const fieldId = useId()
  return (
    <form className="invite-form" action="/agents">
      <label className="visually-hidden" htmlFor={fieldId}>
        The code your agent printed
      </label>
      <input
        id={fieldId}
        className="field"
        name="code"
        required
        maxLength={20}
        placeholder="The code your agent printed"
        autoComplete="off"
        spellCheck={false}
      />
      <Pill type="submit">Open</Pill>
    </form>
  )
}

type LinkedOutcome = { readonly text: (code: string) => string; readonly refused: boolean }

const LET_IN: LinkedOutcome = {
  text: (code) => `Code ${code} is let in: the agent signs in by itself.`,
  refused: false,
}

/** What became of the linked sign-in once it stopped waiting, by its status; none while it waits. */
const LINKED_OUTCOMES: Readonly<Record<AgentLoginStatus | 'missing', LinkedOutcome | null>> = {
  pending: null,
  approved: LET_IN,
  spent: LET_IN,
  denied: { text: (code) => `Code ${code} was turned away.`, refused: false },
  expired: { text: (code) => `Code ${code} expired. Run the sign-in again.`, refused: true },
  missing: {
    text: (code) => `No sign-in has code ${code}. Run the sign-in again.`,
    refused: true,
  },
}

export const Agents = ({
  logins,
  tokens,
  code,
  linked,
  api,
  onChanged,
  now: givenNow,
}: AgentsProps) => {
  const now = useNow(givenNow)
  const linkedCode = linked?.userCode ?? code
  const waiting = logins
    .filter((login) => login.status === 'pending')
    .toSorted(
      (left, right) => Number(right.userCode === linkedCode) - Number(left.userCode === linkedCode),
    )
  const live = tokens.filter((token) => token.revokedAt === null)
  const outcome =
    code === undefined || linked === undefined
      ? null
      : LINKED_OUTCOMES[linked === null ? 'missing' : linked.status]
  return (
    <div className="agents column">
      <section aria-labelledby="agents-waiting">
        <SectionHeading id="agents-waiting">Waiting to sign in</SectionHeading>
        {outcome && code !== undefined ? (
          <output className={outcome.refused ? 'linked-outcome row-refusal' : 'linked-outcome'}>
            {outcome.text(code)}
          </output>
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
                linked={login.userCode === linkedCode}
                api={api}
                onChanged={onChanged}
                now={now}
              />
            ))}
          </ul>
        )}
        {waiting.some((login) => login.userCode === linkedCode) ? null : <CodeForm />}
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
