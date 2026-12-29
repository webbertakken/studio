// Rules: information-architecture.md (Review); connected-apps.md (Destinations).
import { act, fireEvent, render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { describe, expect, it, vi } from 'vitest'
import type { AppView } from '../../../shared/apps'
import type { ReviewItem } from '../../../shared/review'
import { destinationsFor, Review } from './Review'
import type { ReviewApi } from './reviewApi'

const item = (id: string, title: string): ReviewItem => ({
  id,
  asset: `adhoc/image/${id}`,
  project: 'adhoc',
  kind: 'image',
  title,
  model: 'z-image-turbo',
  status: 'waiting',
  sentBy: { id: 'u1', name: 'Ana' },
  sentAt: 0,
  decidedAt: null,
  reason: null,
  url: `/x/${id}.webp`,
})

const minis: AppView = {
  id: 'minis',
  name: 'Minis',
  origin: 'https://app.test',
  icon: 'https://app.test/icon.svg',
  status: 'approved',
  entries: [],
  destinations: [
    { id: 'games', label: 'Games', kinds: ['image'], endpoint: 'https://app.test/in' },
  ],
  approvedScopes: [],
  pendingScopes: [],
  readAt: '2026-12-12T00:00:00.000Z',
  readErrors: null,
  installed: true,
  allowedMembers: null,
}

const api = () => ({
  next: vi.fn(async () => ({
    ok: true as const,
    value: { item: item('b', 'A hen'), position: 2, total: 2 },
  })),
  verdict: vi.fn<ReviewApi['verdict']>(async (itemId, verdict) => ({
    ok: true as const,
    value: {
      ...item(itemId, 'A fox'),
      status: verdict === 'accept' ? ('accepted' as const) : ('rejected' as const),
    },
  })),
  undo: vi.fn(async () => ({ ok: true as const, value: item('a', 'A fox') })),
  deliver: vi.fn(async () => ({ ok: true as const, value: { id: 'd1' } })),
})

const renderReview = (calls = api()) => {
  render(
    <Review
      queues={[{ id: 'adhoc', waiting: 2, decided: 0 }]}
      queue="adhoc"
      first={{ item: item('a', 'A fox'), position: 1, total: 2 }}
      onQueue={vi.fn()}
      apps={[minis]}
      api={calls}
      onChanged={vi.fn(async () => undefined)}
    />,
  )
  return calls
}

describe('Review', () => {
  it('shows one item with its maker and model, and where the queue stands', () => {
    renderReview()
    expect(screen.getByRole('heading', { name: 'A fox' })).toBeDefined()
    expect(screen.getByText('Ana · z-image-turbo')).toBeDefined()
    expect(screen.getByText('1 of 2')).toBeDefined()
  })

  it('accepts with A, announces it with Undo, and sends it on to an app that takes its kind', async () => {
    const calls = renderReview()
    await userEvent.keyboard('a')
    expect(calls.verdict).toHaveBeenCalledWith('a', 'accept', undefined)
    expect(await screen.findByText(/Accepted “A fox”/)).toBeDefined()
    expect(screen.getByRole('heading', { name: 'A hen' })).toBeDefined()
    await userEvent.click(screen.getByRole('button', { name: 'Send to Minis · Games' }))
    expect(calls.deliver).toHaveBeenCalledWith('minis', 'games', 'adhoc/image/a')
    expect(await screen.findByText(/sent to Minis · Games/)).toBeDefined()
    await userEvent.keyboard('u')
    expect(calls.undo).toHaveBeenCalledWith('a')
  })

  it('gives a verdict once while the next work is on its way', async () => {
    const calls = api()
    const { promise, resolve } = Promise.withResolvers<Awaited<ReturnType<typeof calls.next>>>()
    calls.next.mockReturnValueOnce(promise)
    renderReview(calls)
    await userEvent.keyboard('a')
    await screen.findByText(/Accepted “A fox”/)
    await userEvent.keyboard('a')
    await userEvent.click(screen.getByRole('button', { name: /Accept/ }))
    await userEvent.keyboard('{ArrowRight}u')
    expect(calls.verdict).toHaveBeenCalledOnce()
    expect(calls.next).toHaveBeenCalledOnce()
    expect(calls.undo).not.toHaveBeenCalled()
    await act(async () =>
      resolve({ ok: true, value: { item: item('b', 'A hen'), position: 2, total: 2 } }),
    )
    await userEvent.keyboard('a')
    expect(calls.verdict).toHaveBeenLastCalledWith('b', 'accept', undefined)
  })

  it('counts a held key as one press', async () => {
    const calls = renderReview()
    fireEvent.keyDown(window, { key: 'a', repeat: true })
    expect(calls.verdict).not.toHaveBeenCalled()
  })

  it('takes presses again after one that failed', async () => {
    const calls = api()
    calls.verdict.mockResolvedValueOnce({
      ok: false,
      status: 0,
      error: { error: 'The studio could not be reached', code: 'unavailable' },
    })
    renderReview(calls)
    await userEvent.keyboard('a')
    expect((await screen.findByRole('alert')).textContent).toBe('The studio could not be reached')
    await userEvent.keyboard('a')
    expect(calls.verdict).toHaveBeenCalledTimes(2)
  })

  it('asks why before a rejection', async () => {
    const calls = renderReview()
    await userEvent.keyboard('r')
    await userEvent.type(screen.getByLabelText(/Why is it rejected/), 'Too dark')
    await userEvent.click(screen.getByRole('button', { name: 'Reject' }))
    expect(calls.verdict).toHaveBeenCalledWith('a', 'reject', 'Too dark')
  })

  it('skips to the next item without a verdict', async () => {
    const calls = renderReview()
    await userEvent.click(screen.getByRole('button', { name: /Skip/ }))
    expect(calls.next).toHaveBeenCalledWith('adhoc', ['a'])
    expect(calls.verdict).not.toHaveBeenCalled()
  })

  it('offers only approved apps whose destination takes the kind', () => {
    expect(destinationsFor([minis], 'sound')).toEqual([])
    expect(destinationsFor([{ ...minis, status: 'disabled' }], 'image')).toEqual([])
    expect(destinationsFor([minis], 'image')).toHaveLength(1)
  })
})
