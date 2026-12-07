// The app's routes. Signed-in pages sit under the studio layout, which draws the shell.
import { createRootRoute, createRoute, createRouter, Outlet } from '@tanstack/react-router'
import { Shell } from '../shell/Shell'
import { Home } from './screens/Home'
import { More } from './screens/More'
import { NotFound } from './screens/NotFound'

const rootRoute = createRootRoute({ component: Outlet, notFoundComponent: NotFound })

const studioRoute = createRoute({
  getParentRoute: () => rootRoute,
  id: 'studio',
  component: () => (
    <Shell>
      <Outlet />
    </Shell>
  ),
})

const homeRoute = createRoute({
  getParentRoute: () => studioRoute,
  path: '/',
  staticData: { title: 'Home', titleHidden: true },
  component: Home,
})

const moreRoute = createRoute({
  getParentRoute: () => studioRoute,
  path: '/more',
  staticData: { title: 'More' },
  component: More,
})

const routeTree = rootRoute.addChildren([studioRoute.addChildren([homeRoute, moreRoute])])

export const createStudioRouter = () => createRouter({ routeTree, defaultPreload: 'intent' })

declare module '@tanstack/react-router' {
  interface Register {
    router: ReturnType<typeof createStudioRouter>
  }
}
