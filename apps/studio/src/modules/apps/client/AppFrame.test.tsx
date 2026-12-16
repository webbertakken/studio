// Rules: connected-apps.md (In the shell, Session handoff, Messages).
import { act, render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { ApiResult } from '../../../client/api'
import type { AppView, HandedToken } from '../../../shared/apps'
import { AppFrame, type AppFrameProps } from './AppFrame'

const ORIGIN = 'https://app.test'

const app: AppView = {
  id: 'minis',
  name: 'Minis',
  origin: ORIGIN,
  icon: `${ORIGIN}/icon.svg`,
  status: 'approved',
  entries: [{ id: 'ftd', label: 'Differences', path: '/studio/ftd' }],
  destinations: [],
  approvedScopes: ['jobs:run'],
  pendingScopes: [],
  readAt: '2026-12-12T00:00:00.000Z',
  readErrors: null,
  installed: true,
  allowedMembers: null,
}

const handed: ApiResult<HandedToken> = {
  ok: true,
  value: {
    token: 'jwt',
    expiresAt: '2030-03-17T17:46:40.000Z',
    scopes: ['jobs:run'],
    member: { id: 'u1', name: 'Webber', role: 'owner' },
  },
}

const renderFrame = (overrides: Partial<AppFrameProps> = {}) => {
  const props: AppFrameProps = {
    app,
    entry: app.entries[0]!,
    rest: '',
    search: '',
    studioPath: '/apps/minis/ftd',
    theme: 'dark',
    handToken: vi.fn(async () => handed),
    onNavigate: vi.fn(),
    onNotify: vi.fn(),
    readyTimeoutMs: 1000,
    ...overrides,
  }
  const view = render(<AppFrame {...props} />)
  const frame = () => screen.getByTitle<HTMLIFrameElement>('Minis: Differences')
  const posted = () => vi.spyOn(frame().contentWindow!, 'postMessage')
  const fromApp = async (
    data: unknown,
    origin = ORIGIN,
    source: MessageEventSource | null = null,
  ) =>
    act(async () => {
      window.dispatchEvent(
        new MessageEvent('message', { data, origin, source: source ?? frame().contentWindow }),
      )
    })
  return { props, view, frame, posted, fromApp }
}

afterEach(() => {
  vi.useRealTimers()
})

describe('AppFrame', () => {
  it('opens the entry in a sandboxed frame on the app origin', () => {
    const { frame } = renderFrame({ rest: 'pack-3', search: '?x=1' })
    expect(frame().src).toBe(`${ORIGIN}/studio/ftd/pack-3?x=1`)
    expect(frame().getAttribute('sandbox')).toBe(
      'allow-scripts allow-same-origin allow-forms allow-downloads allow-popups',
    )
  })

  it('hands the session to the app origin only, once it says it is ready', async () => {
    const { props, posted, fromApp } = renderFrame()
    const post = posted()
    await fromApp({ type: 'app:ready', version: '1' })
    await vi.waitFor(() => expect(post).toHaveBeenCalled())
    expect(props.handToken).toHaveBeenCalledWith('minis')
    expect(post).toHaveBeenCalledWith(
      {
        type: 'studio:session',
        token: 'jwt',
        expiresAt: '2030-03-17T17:46:40.000Z',
        member: { id: 'u1', name: 'Webber', role: 'owner' },
        theme: 'dark',
      },
      ORIGIN,
    )
  })

  it('hands a fresh token when the app asks for one', async () => {
    const { props, posted, fromApp } = renderFrame()
    const post = posted()
    await fromApp({ type: 'app:token' })
    await vi.waitFor(() => expect(post).toHaveBeenCalledTimes(1))
    expect(props.handToken).toHaveBeenCalledTimes(1)
  })

  it('drops messages from another origin or another window', async () => {
    const { props, fromApp } = renderFrame()
    await fromApp({ type: 'app:token' }, 'https://evil.test')
    await fromApp({ type: 'app:token' }, ORIGIN, window)
    await fromApp({ type: 'studio:session', token: 'x' })
    expect(props.handToken).not.toHaveBeenCalled()
  })

  it('mirrors the app path in the address bar and its notes as toasts', async () => {
    const { props, fromApp } = renderFrame()
    await fromApp({ type: 'app:navigate', path: '/studio/ftd/pack-3' })
    expect(props.onNavigate).toHaveBeenCalledWith('/apps/minis/ftd/pack-3')
    await fromApp({ type: 'app:notify', level: 'success', message: 'Published' })
    expect(props.onNotify).toHaveBeenCalledWith({
      level: 'success',
      message: 'Published',
      from: 'Minis',
    })
  })

  it('sends a studio move to a ready app, but not the move the app made itself', async () => {
    const { props, view, posted, fromApp } = renderFrame()
    await fromApp({ type: 'app:ready' })
    await fromApp({ type: 'app:navigate', path: '/studio/ftd/pack-3' })
    const post = posted()
    view.rerender(<AppFrame {...props} rest="pack-3" studioPath="/apps/minis/ftd/pack-3" />)
    expect(post).not.toHaveBeenCalledWith(
      expect.objectContaining({ type: 'studio:navigate' }),
      ORIGIN,
    )
    view.rerender(<AppFrame {...props} rest="" studioPath="/apps/minis/ftd" />)
    expect(post).toHaveBeenCalledWith({ type: 'studio:navigate', path: '/studio/ftd' }, ORIGIN)
  })

  it('shows Retry and Open in new tab when the app never says it is ready', async () => {
    vi.useFakeTimers()
    renderFrame()
    expect(screen.queryByText('Minis is not answering.')).toBeNull()
    await act(async () => {
      await vi.advanceTimersByTimeAsync(1000)
    })
    expect(screen.getByText('Minis is not answering.')).toBeDefined()
    expect(screen.getByRole('link', { name: 'Open in new tab' }).getAttribute('href')).toBe(
      `${ORIGIN}/studio/ftd`,
    )
    vi.useRealTimers()
    await userEvent.click(screen.getByRole('button', { name: 'Retry' }))
    expect(screen.queryByText('Minis is not answering.')).toBeNull()
  })

  it('says so when the session cannot be handed over', async () => {
    const { fromApp } = renderFrame({
      handToken: vi.fn(async () => ({
        ok: false as const,
        status: 503,
        error: { error: 'down', code: 'unavailable' as const },
      })),
    })
    await fromApp({ type: 'app:ready' })
    await screen.findByText('Minis could not be signed in.')
  })
})
