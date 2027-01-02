import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { ShowMore } from './ShowMore'

/** An observer as browsers have it: it says where a part is once it starts to watch, and then only what changed. */
class WatchesOnce {
  readonly #tell: IntersectionObserverCallback
  constructor(tell: IntersectionObserverCallback) {
    this.#tell = tell
  }
  observe(): void {
    const seen = [{ isIntersecting: isNear } as IntersectionObserverEntry]
    this.#tell(seen, this as unknown as IntersectionObserver)
  }
  disconnect(): void {}
}
let isNear = true

beforeEach(() => {
  isNear = true
  vi.stubGlobal('IntersectionObserver', WatchesOnce)
})
afterEach(() => vi.unstubAllGlobals())

describe('the end of a list that grows', () => {
  it('asks by itself as it comes near', () => {
    const onMore = vi.fn()

    render(<ShowMore reading={false} unread={false} growsFrom={100} onMore={onMore} />)

    expect(onMore).toHaveBeenCalledOnce()
  })

  it('asks on when a page joined so soon that nobody saw it being read', () => {
    const onMore = vi.fn()
    const { rerender } = render(
      <ShowMore reading={false} unread={false} growsFrom={100} onMore={onMore} />,
    )

    rerender(<ShowMore reading={false} unread={false} growsFrom={200} onMore={onMore} />)

    expect(onMore).toHaveBeenCalledTimes(2)
  })

  it('asks once for a page, however often it is drawn', () => {
    const onMore = vi.fn()
    const { rerender } = render(
      <ShowMore reading={false} unread={false} growsFrom={100} onMore={onMore} />,
    )

    rerender(<ShowMore reading={false} unread={false} growsFrom={100} onMore={onMore} />)

    expect(onMore).toHaveBeenCalledOnce()
  })

  it.each([
    ['far away', { near: false, reading: false, unread: false, growsFrom: 100 }],
    ['still reading', { near: true, reading: true, unread: false, growsFrom: 100 }],
    ['not read', { near: true, reading: false, unread: true, growsFrom: 100 }],
    ['one that grows by its button alone', { near: true, reading: false, unread: false }],
  ])('asks nothing by itself when it is %s', (_, { near, ...given }) => {
    isNear = near
    const onMore = vi.fn()

    render(<ShowMore {...given} onMore={onMore} />)

    expect(onMore).not.toHaveBeenCalled()
  })

  it('asks by its button after a page that could not be read, and says so', async () => {
    const onMore = vi.fn()
    render(<ShowMore reading={false} unread growsFrom={100} onMore={onMore} />)

    await userEvent.click(screen.getByRole('button', { name: 'Show more' }))

    expect(onMore).toHaveBeenCalledOnce()
    expect(screen.getByRole('status').textContent).toBe('The next page could not be read.')
  })
})
