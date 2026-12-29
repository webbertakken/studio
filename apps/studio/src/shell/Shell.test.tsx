// Rules: information-architecture.md, Navigation.
import {
  createMemoryHistory,
  createRootRoute,
  createRoute,
  createRouter,
  Outlet,
  RouterProvider,
} from '@tanstack/react-router'
import { act, render, screen, within } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
import { NotFound } from '../client/screens/NotFound'
import { Unreachable } from '../client/screens/Unreachable'
import { Shell } from './Shell'

const root = createRootRoute({
  component: Outlet,
  notFoundComponent: NotFound,
  errorComponent: Unreachable,
})
const studio = createRoute({
  getParentRoute: () => root,
  id: 'studio',
  component: () => (
    <Shell>
      <Outlet />
    </Shell>
  ),
})
const routeTree = root.addChildren([
  studio.addChildren([
    createRoute({
      getParentRoute: () => studio,
      path: '/',
      staticData: { title: 'Home', titleHidden: true },
    }),
    createRoute({
      getParentRoute: () => studio,
      path: '/library',
      staticData: { title: 'Library' },
    }),
    createRoute({
      getParentRoute: () => studio,
      path: '/apps/minis/puzzles',
      staticData: { title: 'Apps' },
      loader: () => ({ pageTitle: 'Puzzles' }),
    }),
    createRoute({ getParentRoute: () => studio, path: '/untitled' }),
    createRoute({
      getParentRoute: () => studio,
      path: '/jobs',
      staticData: { title: 'Jobs' },
      loader: () => Promise.reject(new Error('the studio is down')),
    }),
  ]),
])

const openAt = async (path: string) => {
  const router = createRouter({
    routeTree,
    history: createMemoryHistory({ initialEntries: [path] }),
  })
  await router.load()
  render(<RouterProvider router={router} />)
  return { go: (to: string) => act(() => router.navigate({ to })) }
}

describe('Shell', () => {
  it.each([
    ['/', 'Home · Studio'],
    ['/library', 'Library · Studio'],
    ['/apps/minis/puzzles', 'Puzzles · Studio'],
    ['/untitled', 'Studio'],
    ['/jobs', 'Not reached · Studio'],
  ])('names the tab at %s "%s"', async (path, name) => {
    await openAt(path)

    expect(document.title).toBe(name)
  })

  it('names the tab anew on every page it moves to', async () => {
    const { go } = await openAt('/library')

    await go('/nowhere')
    expect(document.title).toBe('Nothing here · Studio')

    await go('/')
    expect(document.title).toBe('Home · Studio')
  })

  it('heads a page on a phone, whose bar stands in the place of the page bar', async () => {
    await openAt('/library')

    // Without its stylesheet the test sees both bars; a browser shows one of the two (e2e/probes.ts).
    const bars = screen.getAllByRole('banner')
    expect(bars.map((bar) => within(bar).getByRole('heading', { level: 1 }).textContent)).toEqual([
      'Library',
      'Library',
    ])
  })
})
