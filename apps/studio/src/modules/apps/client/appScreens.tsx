// The connected apps' pages (connected-apps.md, App store; In the shell): the store, where a person installs or removes
// the apps offered to them, and an installed app's entry, full height in the shell. Both read the apps the studio's
// layout loaded.
import { getRouteApi, useNavigate, useRouter } from '@tanstack/react-router'
import { useToast } from '../../../shell/toasts'
import { AppFrame } from './AppFrame'
import { appsApi } from './appsApi'
import { AppStore } from './AppStore'

const studio = getRouteApi('/studio')
const appEntry = getRouteApi('/studio/apps/$appId/$entryId/$')

export const StoreScreen = () => {
  const router = useRouter()
  const { apps } = studio.useLoaderData()
  const { me } = studio.useRouteContext()
  return (
    <AppStore
      apps={apps}
      owner={me.role === 'owner'}
      api={appsApi}
      onChanged={() => router.invalidate()}
    />
  )
}

export const AppScreen = () => {
  const { app, entry } = appEntry.useLoaderData()
  // All of the page that is open: the address moves on before the next page opens.
  const open = appEntry.useMatch()
  const { _splat: rest = '' } = open.params
  const search = useRouter().options.stringifySearch(open.search)
  const navigate = useNavigate()
  const notify = useToast()
  return (
    <AppFrame
      key={app.id}
      app={app}
      entry={entry}
      rest={rest}
      search={search}
      studioPath={open.pathname + search}
      theme="dark"
      handToken={appsApi.handToken}
      // The app's frame added the step to the history itself, so Back takes one press.
      onNavigate={(studioPath) => void navigate({ href: studioPath, replace: true })}
      onNotify={notify}
    />
  )
}
