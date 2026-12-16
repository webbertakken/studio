// The connected apps' pages (connected-apps.md, App store; In the shell): the store, where a person installs or removes
// the apps offered to them, and an installed app's entry, full height in the shell. Both read the apps the studio's
// layout loaded.
import { getRouteApi, useNavigate, useRouter, useRouterState } from '@tanstack/react-router'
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
  const { _splat: rest = '' } = appEntry.useParams()
  const search = useRouterState({ select: (state) => state.location.searchStr })
  const pathname = useRouterState({ select: (state) => state.location.pathname })
  const navigate = useNavigate()
  const notify = useToast()
  return (
    <AppFrame
      key={app.id}
      app={app}
      entry={entry}
      rest={rest}
      search={search}
      studioPath={pathname + search}
      theme="dark"
      handToken={appsApi.handToken}
      onNavigate={(studioPath) => void navigate({ href: studioPath })}
      onNotify={notify}
    />
  )
}
