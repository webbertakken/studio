// Rules: docs/specs/011-games/games.md, The funnel.
import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { describe, expect, it, vi } from 'vitest'
import { Funnel } from './Funnel'

const line = (ready: number) => ({
  funnel: [
    { id: 'seen', name: 'Looked at', count: 18_072 },
    { id: 'made', name: 'Being made', count: 28, says: '22 set aside' },
    { id: 'passed', name: 'Passed', count: 255, plays: true },
    { id: 'game', name: 'In the game', count: 0 },
  ],
  plays: { ready, judged: 33, rated: { good: 20, 'so-so': 5, bad: 0 } },
  asks: null,
})
const read = () => screen.getAllByRole('listitem').map((one) => one.textContent)

describe('the funnel of a line', () => {
  it('counts every part in its order, with the reader’s own behind what can be played', () => {
    render(<Funnel line={line(222)} isBusy={false} onOpen={() => {}} />)
    expect(read()).toEqual([
      '18,072Looked at',
      '28Being made22 set aside',
      '255Passed',
      '222Ready to playPlay',
      '33Judged by you20 good, 5 so-so',
      '0In the game',
    ])
  })

  it('plays from what is ready, and offers nothing when none is', async () => {
    const onOpen = vi.fn()
    const { rerender } = render(<Funnel line={line(1)} isBusy={false} onOpen={onOpen} />)
    await userEvent.click(screen.getByRole('button', { name: 'Play' }))
    expect(onOpen).toHaveBeenCalledExactlyOnceWith('plays')
    rerender(<Funnel line={line(0)} isBusy={false} onOpen={onOpen} />)
    expect(screen.queryByRole('button')).toBe(null)
  })

  it('is not there for a line that counts nothing', () => {
    render(<Funnel line={{ plays: null, asks: null }} isBusy={false} onOpen={() => {}} />)
    expect(screen.queryByRole('list')).toBe(null)
  })
})
