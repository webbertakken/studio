// The studio's own routes against a studio that comes and goes
// (information-architecture.md, When the studio cannot be reached).
import { RouterProvider } from '@tanstack/react-router'
import { act, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { AppView } from '../shared/apps'
import type { Me } from '../shared/team'
import { createStudioRouter } from './router'
import { signedIn } from './session'

let visitors = 0
/** Someone new on every call: a page keeps its last read for the person it was read for. */
const newOwner = (): Me => {
  visitors += 1
  const name = `owner-${visitors}`
  return { id: name, name, email: `${name}@studio.test`, image: null, role: 'owner' }
}

const json =
  (body: unknown, status = 200) =>
  () =>
    Response.json(body, { status })

const SIGNED_OUT = json({ error: 'Sign in first', code: 'signed_out' }, 401)
const BUSY = json({ error: 'Try again shortly', code: 'unavailable' }, 503)
const NO_APPS = json({ items: [], nextCursor: null })

const WORKBENCH: AppView = {
  id: 'workbench',
  name: 'Workbench',
  origin: 'https://workbench.test',
  icon: 'https://workbench.test/icon.svg',
  status: 'approved',
  entries: [{ id: 'bench', label: 'Bench', path: '/bench' }],
  destinations: [],
  approvedScopes: [],
  pendingScopes: [],
  readAt: '2026-12-12T00:00:00.000Z',
  readErrors: null,
  installed: true,
  allowedMembers: null,
}

/** A studio whose answers a test sets by path, and that can be out of reach. */
const studio = () => {
  const answers = new Map([
    ['/me', json(newOwner())],
    ['/apps', NO_APPS],
    ['/generation/jobs/all', json({ jobs: [] })],
    [
      '/generation/jobs/board',
      json({ now: '2026-12-12T12:00:00Z', runs: [], next: [], waiting: 0 }),
    ],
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
afterEach(() => {
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

describe('a page of the studio', () => {
  it('stays when reading it again fails, says so, and catches up by itself', async () => {
    const there = studio()
    await openAt('/jobs')
    await heading('Jobs')
    await userEvent.click(await screen.findByRole('radio', { name: 'List' }))

    there.goAway()
    await beat()

    expect(await screen.findByText(BEHIND)).toBeDefined()
    expect(await heading('Jobs')).not.toHaveLength(0)
    expect(screen.getByRole<HTMLInputElement>('radio', { name: 'List' }).checked).toBe(true)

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

  it('that never opened stands still while the studio is away: its button keeps the focus', async () => {
    const there = studio()
    there.goAway()
    await openAt('/jobs')
    const button = await screen.findByRole('button', { name: 'Try again' })
    button.focus()

    await beat()
    await beat()

    expect(document.activeElement).toBe(button)
  })

  it('that cannot be read though the studio answers is tried at once, then every minute', async () => {
    const clock = vi.spyOn(Date, 'now')
    const there = studio()
    there.answer('/generation/jobs/board', BUSY)
    await openAt('/jobs')
    await heading('This page could not be shown.')
    const tries = () => there.asked.filter((path) => path === '/generation/jobs/board').length
    expect(tries()).toBe(1)

    await beat()
    await waitFor(() => expect(tries()).toBe(2))
    await beat()
    await beat()
    expect(tries()).toBe(2)

    clock.mockReturnValue(performance.timeOrigin + performance.now() + 60_000)
    await beat()
    await waitFor(() => expect(tries()).toBe(3))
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

    await waitFor(() => expect(there.asked).toContain('/generation/jobs/board'))
    expect(there.asked).not.toContain('/apps')
  })

  it('says nothing of the page left behind, and shows the apps once they can be read', async () => {
    const there = studio()
    there.answer('/apps', BUSY)
    const router = await openAt('/jobs')
    expect(await screen.findByText(BEHIND)).toBeDefined()

    there.answer('/apps', NO_APPS)
    there.answer('/generation/jobs/board', BUSY)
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
    there.answer('/generation/jobs/board', SIGNED_OUT)
    await beat()

    expect(await screen.findByRole('button', { name: 'Continue with Google' })).toBeDefined()
  })
})

describe('Make, the first page', () => {
  const PICTURE = {
    id: 'fox',
    parentId: null,
    origin: 'generate',
    prompt: 'A fox',
    role: 'generate',
    modelId: 'z-image-turbo',
    route: 'local',
    status: 'done',
    error: null,
    asset: null,
    picturePath: '/fox.png',
    width: 100,
    height: 80,
    estimateMicroUsd: 0,
    shape: null,
    startedAt: null,
    createdAt: '2026-12-12T09:00:00Z',
  }
  const makeStudio = () => {
    const there = studio()
    there.answer('/playground/images', json({ images: [PICTURE] }))
    there.answer('/playground/modes', json({ ready: ['image', 'edit'], needsSetup: [] }))
    there.answer(
      '/generation/model-roles',
      json({
        defaults: { generate: 'z-image-turbo', change: null, remove: null },
        overrides: [],
        records: { generate: null, change: null, remove: null },
        judges: { judge_sound: null, judge_music: null },
      }),
    )
    return there
  }
  const question = () => screen.findByRole('heading', { name: 'What shall we make?' })

  it('opens with nothing selected, and the works of before one press away', async () => {
    makeStudio()
    const router = await openAt('/')

    await question()
    expect(screen.getByRole('button', { name: /^Make a picture/u })).toBeDefined()
    const works = await screen.findByRole('region', { name: 'Pick up again' })
    await userEvent.click(within(works).getByRole('link', { name: /A fox/u }))

    expect(await screen.findByRole('heading', { name: 'A fox' })).toBeDefined()
    expect(router.state.location.search).toEqual({ v: 'fox' })
    expect(screen.queryByRole('heading', { name: 'What shall we make?' })).toBeNull()

    await userEvent.click(screen.getByRole('link', { name: 'Studio' }))
    await question()
    expect(router.state.location.search).toEqual({})
  })

  it('keeps the links to Make from before: the mode and the picture they name open', async () => {
    makeStudio()
    const router = await openAt('/make?v=fox&mode=edit')

    await waitFor(() => expect(router.state.location.pathname).toBe('/'))
    expect(router.state.location.search).toEqual({ v: 'fox', mode: 'edit' })
    expect(await screen.findByRole('heading', { name: 'A fox' })).toBeDefined()
  })

  it('shows what the others on the team made, each in its place on the wall, and not the reader’s own', async () => {
    const there = makeStudio()
    const me = newOwner()
    there.answer('/me', json(me))
    const made = (id: string, maker: string) => {
      const lead = {
        id: `picture.${id}`,
        kind: 'picture',
        title: `A ${id}`,
        prompt: `A ${id}`,
        maker: { id: maker, name: maker },
        project: '__prototype__',
        model: null,
        machine: null,
        madeAt: '2026-12-12T09:00:00Z',
        asset: id,
        file: `/${id}.png`,
        face: `/${id}.png`,
        width: 100,
        height: 80,
        wantsPoster: false,
      }
      return { lead, members: [lead], until: lead.madeAt }
    }
    there.answer(
      '/library/bursts',
      json({ bursts: [made('lion', 'ada'), made('fox', me.id)], next: null }),
    )
    await openAt('/')

    const team = await screen.findByRole('region', { name: 'New from the team' })
    const links = within(team)
      .getAllByRole('link')
      .map((link) => link.getAttribute('href'))
    expect(links).toEqual(['/explore', '/explore?item=picture.lion'])
  })

  it('takes the words of a work into the composer once, and keeps what becomes of them', async () => {
    const there = makeStudio()
    there.answer(
      '/library/items/picture.fox',
      json({
        id: 'picture.fox',
        kind: 'picture',
        project: '__prototype__',
        title: 'A fox at dawn',
        prompt: 'A fox at dawn',
        model: null,
        machine: null,
        maker: { id: 'ada', name: 'Ada' },
        agent: null,
        parameters: {},
        madeAt: '2026-12-12T09:00:00Z',
        asset: 'fox',
        file: '/fox.png',
        face: '/fox.png',
        width: 100,
        height: 80,
        wantsPoster: false,
      }),
    )
    const router = await openAt('/?like=picture.fox')
    const prompt = await screen.findByLabelText<HTMLTextAreaElement>('Prompt')
    expect(prompt.value).toBe('A fox at dawn')
    expect(router.state.location.search).toEqual({})
    await userEvent.type(prompt, ', in snow')
    await act(() => router.navigate({ to: '/more' }))
    await act(() => router.navigate({ to: '/' }))
    expect((await screen.findByLabelText<HTMLTextAreaElement>('Prompt')).value).toBe(
      'A fox at dawn, in snow',
    )
  })

  it('reads what the start page shows only while nothing is open', async () => {
    const there = makeStudio()
    await openAt('/?v=fox')

    await screen.findByRole('heading', { name: 'A fox' })
    expect(there.asked).not.toContain('/library/bursts')
  })
})

describe('a connected app', () => {
  const openBench = async () => {
    const there = studio()
    there.answer('/apps', json({ items: [WORKBENCH], nextCursor: null }))
    there.answer(
      '/apps/workbench/token',
      json({
        token: 'jwt',
        expiresAt: '2030-03-17T17:46:40.000Z',
        scopes: [],
        member: { id: 'ada', name: 'Ada', role: 'owner' },
      }),
    )
    const router = await openAt('/apps/workbench/bench?sort=new')
    const frame = await screen.findByTitle<HTMLIFrameElement>('Workbench: Bench')
    const from = { origin: WORKBENCH.origin, source: frame.contentWindow }
    const says = (data: unknown) =>
      act(async () => window.dispatchEvent(new MessageEvent('message', { data, ...from })))
    await says({ type: 'app:ready', version: '1' })
    return { router, frame, says }
  }

  it('leads to the studio for a page that it no longer has and the studio does, as it was asked for', async () => {
    const there = studio()
    there.answer('/apps', json({ items: [WORKBENCH], nextCursor: null }))
    there.answer('/generation/picture-benchmark', json({}, 503))

    const router = await openAt(
      '/apps/workbench/benchmarks?compare=1&bench=edit&ref=petrel&case=v1-e01',
    )

    expect(router.state.location.pathname).toBe('/benchmarks')
    expect(router.state.location.search).toMatchObject({
      bench: 'edit',
      ref: 'petrel',
      case: 'v1-e01',
    })
  })

  it('keeps its own page of that name for as long as it has one, and has no page it never had', async () => {
    const there = studio()
    const entries = [{ id: 'benchmarks', label: 'Benchmarks', path: '/benchmarks' }]
    there.answer('/apps', json({ items: [{ ...WORKBENCH, entries }], nextCursor: null }))

    const router = await openAt('/apps/workbench/benchmarks')
    expect(await screen.findByTitle('Workbench: Benchmarks')).toBeDefined()

    await act(() => router.navigate({ href: '/apps/workbench/sails' }))
    expect(router.state.location.pathname).toBe('/apps/workbench/sails')
  })

  it('is told the page Back leads to, not the one it leaves', async () => {
    const { router, frame } = await openBench()
    await act(() => router.navigate({ href: '/apps/workbench/bench/pack-3' }))
    const posted = vi.spyOn(frame.contentWindow!, 'postMessage')

    act(() => router.history.back())

    await waitFor(() => expect(posted).toHaveBeenCalled())
    expect(posted.mock.calls).toEqual([
      [{ type: 'studio:navigate', path: '/bench?sort=new' }, WORKBENCH.origin],
    ])
  })

  it('adds no step to the history for its own move, as its frame already did', async () => {
    const { router, says } = await openBench()
    const moves: string[] = []
    router.history.subscribe(({ action }) => moves.push(action.type))

    await says({ type: 'app:navigate', path: '/bench/pack-3' })

    await waitFor(() => expect(router.state.location.pathname).toBe('/apps/workbench/bench/pack-3'))
    expect(moves).toEqual(['REPLACE'])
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
