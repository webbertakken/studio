// Keys and caps, in Settings (information-architecture.md, Jobs, Machines, Models, Settings): each
// hosted provider, whether its key is set, this month's spend against its cap, and the owner's
// field to change the cap.
import { useId, useState } from 'react'
import { type ApiResult, callDecoded, jsonBody } from '../../../client/api'
import { Pill } from '../../../design/controls'
import { eurOfMicroUsd } from '../../../shared/hosted/providers'
import type { HostedProviderView } from '../../../shared/hosted/views'
import {
  decodeHostedProviderAnswer,
  decodeHostedProvidersAnswer,
} from '../../../shared/hosted/views'

export const loadProviders = async () => {
  const result = await callDecoded('/hosted/hosted/providers', decodeHostedProvidersAnswer)
  if (!result.ok) throw new Error(result.error.error)
  return result.value
}

export const setCap = (provider: string, capEur: number) =>
  callDecoded(`/hosted/hosted/providers/${provider}/cap`, decodeHostedProviderAnswer, {
    method: 'PUT',
    ...jsonBody({ capEur }),
  })

const eur = new Intl.NumberFormat('en-GB', { style: 'currency', currency: 'EUR' })

/** Spend against the cap, in euros at the rate the cap is kept by (shared/hosted/providers.ts). */
export const spendWords = (provider: Pick<HostedProviderView, 'spentMicroUsd' | 'capCents'>) =>
  `${eur.format(eurOfMicroUsd(provider.spentMicroUsd))} spent of a ${eur.format(provider.capCents / 100)} cap`

/** Share of the cap spent, 0 to 1. */
export const spentShare = (provider: Pick<HostedProviderView, 'spentMicroUsd' | 'capCents'>) =>
  provider.capCents <= 0
    ? 1
    : Math.min(1, eurOfMicroUsd(provider.spentMicroUsd) / (provider.capCents / 100))

type KeysAndCapsProps = {
  readonly owner: boolean
  readonly month: string
  readonly providers: ReadonlyArray<HostedProviderView>
  readonly setCap: (provider: string, capEur: number) => Promise<ApiResult<unknown>>
  readonly onChanged: () => Promise<void>
}

const ProviderRow = ({
  provider,
  owner,
  setCap: save,
  onChanged,
}: { provider: HostedProviderView } & Pick<KeysAndCapsProps, 'owner' | 'setCap' | 'onChanged'>) => {
  const fieldId = useId()
  const [cap, setCapText] = useState(String(provider.capCents / 100))
  const [refusal, setRefusal] = useState<string | undefined>()
  const [busy, setBusy] = useState(false)
  const share = spentShare(provider)
  const submit = async () => {
    setBusy(true)
    const result = await save(provider.provider, Number(cap))
    setBusy(false)
    setRefusal(result.ok ? undefined : result.error.error)
    if (result.ok) await onChanged()
  }
  return (
    <li className="provider-row">
      <span className="row-text">
        <span>{provider.label}</span>
        <span className="quiet type-label">
          {provider.configured ? 'Key set' : 'No key: its models do not run'} · {provider.calls}{' '}
          {provider.calls === 1 ? 'run' : 'runs'} this month
          {provider.refused > 0 ? ` · ${provider.refused} refused at the cap` : ''}
        </span>
        <span className="spend">
          <span className="spend-words">{spendWords(provider)}</span>
          <meter
            className="spend-meter"
            min={0}
            max={1}
            low={0.75}
            high={0.9}
            optimum={0}
            value={share}
            aria-label={`${Math.round(share * 100)} % of the cap spent`}
          />
        </span>
      </span>
      {owner ? (
        <form
          className="row-actions"
          onSubmit={(event) => {
            event.preventDefault()
            void submit()
          }}
        >
          <label className="visually-hidden" htmlFor={fieldId}>
            Monthly cap for {provider.label} in euros
          </label>
          <input
            id={fieldId}
            className="field cap-field"
            inputMode="decimal"
            value={cap}
            onChange={(event) => setCapText(event.target.value)}
          />
          <Pill type="submit" variant="secondary" disabled={busy}>
            Set cap
          </Pill>
        </form>
      ) : null}
      {refusal ? (
        <p className="row-refusal" role="alert">
          {refusal}
        </p>
      ) : null}
    </li>
  )
}

export const KeysAndCaps = ({
  owner,
  month,
  providers,
  setCap: save,
  onChanged,
}: KeysAndCapsProps) => (
  <div className="column">
    <p className="quiet">
      Hosted models run on a provider’s account and cost money; each provider stops taking runs at
      its monthly cap. Spend for {month}.
    </p>
    <ul className="rows">
      {providers.map((provider) => (
        <ProviderRow
          key={provider.provider}
          provider={provider}
          owner={owner}
          setCap={save}
          onChanged={onChanged}
        />
      ))}
    </ul>
  </div>
)
