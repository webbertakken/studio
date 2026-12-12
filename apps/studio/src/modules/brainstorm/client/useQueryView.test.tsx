// @vitest-environment jsdom
import { act, cleanup, render, waitFor } from '@testing-library/react'
import { useEffect } from 'react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { Fold } from '../../../shared/brainstorm/expansion'
import { BrainstormRefusalError } from './brainstormApi'
import { aPicture, aTakes, aView, fakeApi } from './test/fixtures'
import { announcementOf, useQueryView, waitingForWorker } from './useQueryView'

/** brainstorming.md, Expanding a query, Speed and Accessibility. */

type Hook = ReturnType<typeof useQueryView>
const probe: { current: Hook | null } = { current: null }
function Probe({
  api,
  queryId,
  galleryAngles = null,
}: {
  api: ReturnType<typeof fakeApi>
  queryId: string
  galleryAngles?: number | null
}) {
  const value = useQueryView(api, { brainstormId: 'b1', queryId, galleryAngles })
  useEffect(() => {
    probe.current = value
  })
  return null
}

afterEach(() => {
  cleanup()
  probe.current = null
  vi.useRealTimers()
})

describe('Fold.statuses', () => {
  it('updates solution and idea pictures from fresher states', () => {
    const view = aView()
    const updated = Fold.statuses(view, [
      { id: 'w0', state: 'running', error: null, imagePath: null },
      { id: 'd1-i0-picture', state: 'failed', error: 'oom', imagePath: null },
    ])
    expect(updated.pictures[0]?.state).toBe('running')
    expect(updated.directions[0]?.ideas[0]?.picture?.error).toBe('oom')
    expect(updated.pictures[1]).toBe(view.pictures[1])
  })
})

describe('waitingForWorker', () => {
  it('holds once a picture waits queued past 20 s (brainstorming.md, States: No worker)', () => {
    const view = aView({
      pictures: [aPicture({ id: 'w0', state: 'queued', queuedAt: '2026-11-15T12:00:00.000Z' })],
    })
    expect(waitingForWorker(view, Date.parse('2026-11-15T12:00:10.000Z'))).toBe(false)
    expect(waitingForWorker(view, Date.parse('2026-11-15T12:00:21.000Z'))).toBe(true)
  })
})

describe('announcementOf', () => {
  it('says what arrived, politely (brainstorming.md, Accessibility)', () => {
    const empty = aView({ directions: [], pictures: [] })
    expect(announcementOf(empty, aView())).toBe(
      'Four directions written. Six pictures queued. Six pictures queued. Ideas written',
    )
    expect(announcementOf(null, aView())).toBeNull()
    expect(announcementOf(aView(), aView())).toBeNull()
  })
})

describe('useQueryView', () => {
  it('expands the base query and shows its view', async () => {
    const api = fakeApi()
    render(<Probe api={api} queryId="q1" />)
    await waitFor(() => expect(probe.current?.view?.query.id).toBe('q1'))
    expect(api.focus).toHaveBeenCalledWith('b1', 'q1')
  })

  it('reads the picture states every 2 s while one is in flight', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true })
    const view = aView({ query: aView().query })
    const api = fakeApi({ ...view, pictures: [aPicture({ id: 'w0', state: 'queued' })] })
    render(<Probe api={api} queryId="q-flying" />)
    await waitFor(() => expect(probe.current?.view).not.toBeNull())
    await act(async () => {
      await vi.advanceTimersByTimeAsync(2100)
    })
    expect(api.pictureStatuses).toHaveBeenCalled()
  })

  it('names a refused part in place, and Retry asks for it again', async () => {
    const api = fakeApi(
      aView({
        query: {
          ...aView().query,
          id: 'q-refused',
          parts: { ...aView().query.parts, wide: { state: 'idle', error: null } },
        },
      }),
    )
    api.writePictures.mockRejectedValueOnce(
      new BrainstormRefusalError(429, 'wordsTooFast', 'too fast'),
    )
    render(<Probe api={api} queryId="q-refused" />)
    await waitFor(() =>
      expect(probe.current?.refusalOf({ queryId: 'q-refused', part: 'wide' })).toMatch(
        /words calls in a minute/,
      ),
    )
    await act(async () => {
      await probe.current?.retry({ queryId: 'q-refused', part: 'wide' })
    })
    expect(api.writePictures).toHaveBeenLastCalledWith('q-refused', 'wide')
    expect(probe.current?.refusalOf({ queryId: 'q-refused', part: 'wide' })).toBeNull()
  })
})

describe('useQueryView in the Gallery (brainstorming.md, Gallery view)', () => {
  it('writes no angles unless the Gallery is shown', async () => {
    const api = fakeApi()
    render(<Probe api={api} queryId="q1" />)
    await waitFor(() => expect(probe.current?.view?.query.id).toBe('q1'))
    expect(api.writeAngles).not.toHaveBeenCalled()
  })

  it('fills the Gallery to the slider’s count and shows the takes', async () => {
    const api = fakeApi()
    render(<Probe api={api} queryId="q1" galleryAngles={24} />)
    await waitFor(() => expect(probe.current?.view?.gallery).toHaveLength(48))
    expect(api.writeAngles).toHaveBeenCalledWith('q1', 24)
  })

  it('names a refused Gallery in place, and Retry fills it', async () => {
    const api = fakeApi()
    api.writeAngles.mockRejectedValueOnce(
      new BrainstormRefusalError(429, 'wordsTooFast', 'Too fast'),
    )
    render(<Probe api={api} queryId="q1" galleryAngles={16} />)
    const key = { queryId: 'q1', part: 'gallery' } as const
    await waitFor(() => expect(probe.current?.refusalOf(key)).not.toBeNull())
    await act(async () => {
      await probe.current?.retry(key)
    })
    await waitFor(() => expect(api.writeAngles).toHaveBeenCalledTimes(2))
    expect(api.writeAngles).toHaveBeenLastCalledWith('q1', 16)
    expect(probe.current?.refusalOf(key)).toBeNull()
  })

  it('reads the takes’ states while one is in flight', () => {
    const view = aView({
      gallery: [
        aPicture({
          id: 'g0',
          slot: 'gallery',
          state: 'queued',
          queuedAt: '2026-11-15T12:00:00.000Z',
        }),
      ],
    })
    expect(waitingForWorker(view, Date.parse('2026-11-15T12:00:21.000Z'))).toBe(true)
  })

  it('says when angles arrive', () => {
    expect(announcementOf(aView(), aView({ gallery: aTakes(8) }))).toBe('Angles written')
  })
})
