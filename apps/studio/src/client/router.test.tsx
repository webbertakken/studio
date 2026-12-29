// The studio's own routes against a studio that comes and goes
// (information-architecture.md, When the studio cannot be reached).
import { RouterProvider } from '@tanstack/react-router'
import { act, render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { Me } from '../shared/team'
import { createStudioRouter } from './router'
import { signedIn } from './session'

const owner: Me = {
  id: 'ada',
  name: 'Ada',
  email: 'ada@studio.test',
  image: null,
  role: 'owner',
}

const json =
  (body: unknown, status = 200) =>
  () =>
    Response.json(body, { status })

const SIGNED_OUT = json({ error: 'Sign in first', code: 'signed_out' }, 401)
const BUSY = json({ error: 'Try again shortly', code: 'unavailable' }, 503)
const NO_APPS = json({ items: [], nextCursor: null })

/** A studio whose answers a test sets by path, and that can be out of reach. */
const studio = () => {
  const answers = new Map([
    ['/me', json(owner)],
    ['/apps', NO_APPS],
    ['/generation/jobs/all', json({ jobs: [] })],
    ['/generation/jobs/counts', json({ counts: [] })],
    ['/generation/workers', json({ workers: [] })],
    ['/sign-in/methods', json({ google: true, email: true })],
  ])
  const asked: string[] = []
  let away = false
  vi.stubGlobal('fetch', async (input: string) => {
    const path = new URL(input, 'https://studio.test').pathname.replace('/api/v1', '')
    asked.push(path)
    if (away) throw new TypeError('Failed to fetch')
    return (answers.get(path) ?? json({ error: 'gone', code: 'not_found' }, 404))()
  })
  return {
    asked,
    answer: (path: string, answer: () => Response) => answers.set(path, answer),
    goAway: () => (away = true),
    comeBack: () => (away = false),
  }
}

const openAt = async (path: string) => {
  window.history.replaceState(null, '', path)
  const router = createStudioRouter()
  render(<RouterProvider router={router} />)
  await waitFor(() => expect(router.state.status).toBe('idle'))
  return router
}

/** What a live page does on its beat: it reads itself again. */
const beat = () => act(async () => document.dispatchEvent(new Event('visibilitychange')))
const heading = (name: string) => screen.findAllByRole('heading', { level: 1, name })
const BEHIND = /this page may be out of date/u

beforeEach(() => signedIn.forget())
afterEach(() => vi.unstubAllGlobals())

describe('a page of the studio', () => {
  it('stays when reading it again fails, says so, and catches up by itself', async () => {
    const there = studio()
    await openAt('/jobs')
    await heading('Jobs')
    await userEvent.click(await screen.findByRole('radio', { name: 'By machine' }))

    there.goAway()
    await beat()

    expect(await screen.findByText(BEHIND)).toBeDefined()
    expect(await heading('Jobs')).not.toHaveLength(0)
    expect(screen.getByRole<HTMLInputElement>('radio', { name: 'By machine' }).checked).toBe(true)

    there.comeBack()
    await act(async () => window.dispatchEvent(new Event('online')))

    await waitFor(() => expect(screen.queryByText(BEHIND)).toBeNull())
    expect(await heading('Jobs')).not.toHaveLength(0)
  })

  it('that never opened opens by itself once the studio is back', async () => {
    const there = studio()
    there.goAway()
    await openAt('/jobs')
    await heading('The studio could not be reached.')

    there.comeBack()
    await act(async () => window.dispatchEvent(new Event('online')))

    expect(await heading('Jobs')).not.toHaveLength(0)
  })

  it('reads itself without asking who is signed in first', async () => {
    const there = studio()
    const router = await openAt('/more')
    there.asked.length = 0

    await act(() => router.navigate({ to: '/jobs' }))

    await heading('Jobs')
    expect(there.asked).not.toContain('/me')
  })

  it('reads the apps of the rail once, not on every beat', async () => {
    const there = studio()
    await openAt('/jobs')
    await heading('Jobs')
    there.asked.length = 0

    await beat()

    await waitFor(() => expect(there.asked).toContain('/generation/jobs/all'))
    expect(there.asked).not.toContain('/apps')
  })

  it('says nothing of the page left behind, and shows the apps once they can be read', async () => {
    const there = studio()
    there.answer('/apps', BUSY)
    const router = await openAt('/jobs')
    expect(await screen.findByText(BEHIND)).toBeDefined()

    there.answer('/apps', NO_APPS)
    there.answer('/generation/jobs/all', BUSY)
    await beat()
    await waitFor(() => expect(there.asked.filter((path) => path === '/apps')).toHaveLength(2))
    expect(await screen.findByText(BEHIND)).toBeDefined()

    await act(() => router.navigate({ to: '/more' }))
    await waitFor(() => expect(screen.queryByText(BEHIND)).toBeNull())
  })

  it('gives way to sign-in once nobody is signed in any more', async () => {
    const there = studio()
    await openAt('/jobs')
    await heading('Jobs')

    there.answer('/me', SIGNED_OUT)
    there.answer('/generation/jobs/all', SIGNED_OUT)
    await beat()

    expect(await screen.findByRole('button', { name: 'Continue with Google' })).toBeDefined()
  })
})

describe('sign-in', () => {
  it('asks once who is signed in', async () => {
    const there = studio()
    there.answer('/me', SIGNED_OUT)

    await openAt('/')

    expect(await screen.findByRole('button', { name: 'Continue with Google' })).toBeDefined()
    expect(there.asked.filter((path) => path === '/me')).toHaveLength(1)
  })
})
