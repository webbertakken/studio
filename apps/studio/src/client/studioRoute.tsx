// The two routes every other hangs from: the root, which knows who is signed in, and the studio layout, which draws the
// shell and sends signed-out visitors to sign in (information-architecture.md, Sign in).
import { createRootRoute, createRoute, Outlet, redirect } from '@tanstack/react-router'
import { loadApps } from '../modules/apps/client/appsApi'
import { KeepNews } from '../modules/reports/client/ReportEntry'
import { Shell } from '../shell/Shell'
import { ToastProvider } from '../shell/toasts'
import { BehindNotice } from './BehindNotice'
import { Profile } from './Profile'
import { NotFound } from './screens/NotFound'
import { Unreachable } from './screens/Unreachable'
import { pageReads, signedIn } from './session'

export const rootRoute = createRootRoute({
  beforeLoad: async () => ({ me: await signedIn.me() }),
  component: Outlet,
  notFoundComponent: NotFound,
  errorComponent: Unreachable,
})

export const studioRoute = createRoute({
  getParentRoute: () => rootRoute,
  id: 'studio',
  beforeLoad: ({ context, location }) => {
    if (!context.me) throw redirect({ to: '/sign-in', replace: location.pathname === '/' })
    return { me: context.me }
  },
  // The apps the shell lists change rarely: read once, again after a change in Settings. The shell draws without them.
  loader: pageReads.steady(loadApps, { of: () => 'apps', otherwise: { apps: [] } }),
  staleTime: Infinity,
  component: function StudioLayout() {
    const { me } = studioRoute.useRouteContext()
    const { apps } = studioRoute.useLoaderData()
    return (
      <ToastProvider>
        <BehindNotice />
        <KeepNews />
        <Shell profile={<Profile me={me} />} apps={apps}>
          <Outlet />
        </Shell>
      </ToastProvider>
    )
  },
})
