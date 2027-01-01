// The app store (connected-apps.md, App store): the approved apps offered to the person, each with what it adds, and
// Install or Remove. An installed app's tools stand here, and a game's tools on the game's page as well.
import { useState } from 'react'
import type { ApiResult } from '../../../client/api'
import { Pill } from '../../../design/controls'
import { appTools, type AppView } from '../../../shared/apps'
import { storeApps } from '../../../shell/navigation'
import { appRefusalWords } from './Apps'
import { ToolLinks } from './ToolLinks'

export type StoreApi = {
  readonly install: (appId: string) => Promise<ApiResult<unknown>>
  readonly uninstall: (appId: string) => Promise<ApiResult<unknown>>
}

type StoreProps = {
  readonly apps: ReadonlyArray<AppView>
  /** The owner: offered every approved app, and the one who approves them in Settings. */
  readonly owner: boolean
  readonly api: StoreApi
  readonly onChanged: () => Promise<void>
}

const StoreRow = ({
  app,
  api,
  onChanged,
}: { app: AppView } & Pick<StoreProps, 'api' | 'onChanged'>) => {
  const [busy, setBusy] = useState(false)
  const [refusal, setRefusal] = useState<string | undefined>()
  const change = async () => {
    setBusy(true)
    const result = await (app.installed ? api.uninstall(app.id) : api.install(app.id))
    setBusy(false)
    setRefusal(appRefusalWords(result))
    if (result.ok) await onChanged()
  }
  return (
    <li className="app-row store-row">
      <span className="row-text">
        <span className="app-row-name">
          <img src={app.icon} alt="" width={20} height={20} className="app-icon" />
          {app.name}
          {app.installed ? <span className="parameter-tag type-label">Installed</span> : null}
        </span>
        {app.installed ? (
          <ToolLinks of={app.name} tools={appTools([app])} />
        ) : (
          <span className="quiet type-label">
            {app.entries.map((entry) => entry.label).join(', ')}
          </span>
        )}
      </span>
      <span className="row-actions">
        <Pill
          variant={app.installed ? 'quiet' : 'primary'}
          disabled={busy}
          aria-label={`${app.installed ? 'Remove' : 'Install'} ${app.name}`}
          onClick={() => void change()}
        >
          {app.installed ? 'Remove' : 'Install'}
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

export const AppStore = ({ apps, owner, api, onChanged }: StoreProps) => {
  const offered = storeApps(apps)
  if (offered.length === 0)
    return owner ? (
      <p className="quiet">
        No app is approved yet. Add and approve one in <a href="/settings">Settings</a>; then
        install it here and offer it to the team.
      </p>
    ) : (
      <p className="quiet">No apps are offered to you yet. The owner offers them.</p>
    )
  return (
    <section className="apps app-store" aria-label="Apps">
      <p className="quiet">
        Install an app to use its tools. Removing it hides them; your work in it stays.
      </p>
      <ul className="rows">
        {offered.map((app) => (
          <StoreRow key={app.id} app={app} api={api} onChanged={onChanged} />
        ))}
      </ul>
    </section>
  )
}
