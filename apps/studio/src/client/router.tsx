// The app's routes. Signed-in pages sit under the studio layout, which draws the shell; signed-out
// visitors are sent to sign in (information-architecture.md, Sign in).
import {
  createRootRoute,
  createRoute,
  createRouter,
  Outlet,
  redirect,
  useRouter,
} from '@tanstack/react-router'
import { z } from 'zod'
import { Team } from '../modules/team/client/Team'
import { loadTeam, teamApi } from '../modules/team/client/teamApi'
import { inviteGreetingSchema } from '../shared/team'
import { Shell } from '../shell/Shell'
import { callApi } from './api'
import { Profile } from './Profile'
import { Home } from './screens/Home'
import { Invite } from './screens/Invite'
import { More } from './screens/More'
import { NotFound } from './screens/NotFound'
import { SignIn } from './screens/SignIn'
import { Unreachable } from './screens/Unreachable'
import { loadMe } from './session'

const rootRoute = createRootRoute({
  beforeLoad: async () => ({ me: await loadMe() }),
  component: Outlet,
  notFoundComponent: NotFound,
  errorComponent: Unreachable,
})

const signInRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/sign-in',
  validateSearch: z.object({ error: z.string().optional() }),
  beforeLoad: ({ context }) => {
    if (context.me) throw redirect({ to: '/' })
  },
  component: function SignInRoute() {
    return <SignIn error={signInRoute.useSearch().error} />
  },
})

const inviteRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/invite/$token',
  loader: async ({ params }) => {
    const result = await callApi(
      `/invites/by-token/${encodeURIComponent(params.token)}`,
      inviteGreetingSchema,
    )
    if (result.ok) return result.value
    if (result.status === 404) return undefined
    throw new Error(result.error.error)
  },
  component: function InviteRoute() {
    return <Invite greeting={inviteRoute.useLoaderData()} />
  },
})

const studioRoute = createRoute({
  getParentRoute: () => rootRoute,
  id: 'studio',
  beforeLoad: ({ context, location }) => {
    if (!context.me) throw redirect({ to: '/sign-in', replace: location.pathname === '/' })
    return { me: context.me }
  },
  component: function StudioLayout() {
    const { me } = studioRoute.useRouteContext()
    return (
      <Shell profile={<Profile me={me} />}>
        <Outlet />
      </Shell>
    )
  },
})

const homeRoute = createRoute({
  getParentRoute: () => studioRoute,
  path: '/',
  staticData: { title: 'Home', titleHidden: true },
  component: function HomeRoute() {
    return <Home me={homeRoute.useRouteContext().me} />
  },
})

const moreRoute = createRoute({
  getParentRoute: () => studioRoute,
  path: '/more',
  staticData: { title: 'More' },
  component: More,
})

const settingsRoute = createRoute({
  getParentRoute: () => studioRoute,
  path: '/settings',
  staticData: { title: 'Settings' },
  loader: loadTeam,
  component: function SettingsRoute() {
    const router = useRouter()
    const { members, invites } = settingsRoute.useLoaderData()
    return (
      <Team
        me={settingsRoute.useRouteContext().me}
        members={members}
        invites={invites}
        api={teamApi}
        onChanged={() => router.invalidate()}
      />
    )
  },
})

const routeTree = rootRoute.addChildren([
  signInRoute,
  inviteRoute,
  studioRoute.addChildren([homeRoute, moreRoute, settingsRoute]),
])

export const createStudioRouter = () => createRouter({ routeTree, defaultPreload: 'intent' })

declare module '@tanstack/react-router' {
  interface Register {
    router: ReturnType<typeof createStudioRouter>
  }
}
