// Rules: docs/specs/012-reports/reports.md, My reports; The stars; Points.
import { act, cleanup, render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { ApiResult } from '../../../client/api'
import type { SeenReport, SeenReports } from '../../../shared/reports/reportsApi'
import { MyReports } from './MyReports'
import { reportNews } from './reporting'

const NOW = new Date('2030-01-04T10:00:00.000Z')

const report = (more: Partial<SeenReport> = {}): SeenReport => ({
  number: 12,
  id: 'report-12',
  kind: 'bug',
  title: 'The song starts over',
  details: 'I chose a sound.',
  at: '2030-01-02T10:00:00.000Z',
  stands: 'received',
  changed: '2030-01-02T10:00:00.000Z',
  hasPicture: false,
  answers: [],
  stars: null,
  points: 0,
  isNew: false,
  ...more,
})
const answered = (more: Partial<SeenReport> = {}) =>
  report({
    stands: 'done',
    points: 2,
    answers: [
      { by: 'Studio', words: 'It plays on.', at: '2030-01-03T10:00:00.000Z', hasPicture: true },
    ],
    ...more,
  })

const show = (reports: readonly SeenReport[], more: Partial<SeenReports> = {}) => {
  const ok: ApiResult<null> = { ok: true, value: null }
  const client = {
    star: vi.fn(async () => ok),
    read: vi.fn(async () => ok),
    pictureUrl: (number: number, nth?: number) => `/pictures/${number}/${nth ?? 0}`,
  }
  const onChanged = vi.fn()
  const seen: SeenReports = {
    isWhole: true,
    points: { all: 7, bug: 5, idea: 2 },
    reports: [...reports],
    asOf: NOW.toISOString(),
    ...more,
  }
  render(<MyReports seen={seen} client={client} onChanged={onChanged} now={NOW} />)
  return { client, onChanged }
}

const row = () => screen.getByRole('button', { name: /The song starts over/ })

afterEach(() => {
  cleanup()
  reportNews.set(0)
})

describe('my reports', () => {
  it('teach the first step while there are none', () => {
    show([], { points: { all: 0, bug: 0, idea: 0 } })
    expect(screen.getByText(/You reported nothing yet/)).toBeTruthy()
    expect(screen.getByRole('button', { name: 'Suggest an improvement' })).toBeTruthy()
  })

  it('say how each stands, what it earned, and what is next to reach', () => {
    show([answered()])
    expect(row().textContent).toContain('Fixed')
    expect(row().textContent).toContain('2 points')
    expect(row().textContent).toContain('Not rated yet')
    const score = screen.getByRole('region', { name: 'Your points' })
    expect(score.textContent).toContain('Sharp Eye')
    expect(score.textContent).toContain('7 points: 5 for bugs, 2 for ideas')
    expect(score.textContent).toContain('3 points to Trusted Voice')
  })

  it('open a new answer by themselves, and it is read by then', async () => {
    reportNews.set(1)
    const { client } = show([answered({ isNew: true })])
    expect(row().getAttribute('aria-expanded')).toBe('true')
    expect(screen.getByText('It plays on.')).toBeTruthy()
    expect(screen.getByAltText('How it looks now').getAttribute('src')).toBe('/pictures/12/1')
    await act(async () => undefined)
    expect(client.read).toHaveBeenCalledWith(NOW.toISOString())
    expect(reportNews.get()).toBe(0)
  })

  it('tell what happened from the first to the last, once opened', async () => {
    show([
      answered({ stands: 'back', stars: { given: 2, words: 'Still.', at: NOW.toISOString() } }),
    ])
    expect(screen.queryByRole('list', { name: 'What happened' })).toBeNull()
    await userEvent.click(row())
    const events = within(screen.getByRole('list', { name: 'What happened' })).getAllByRole(
      'listitem',
    )
    expect(events.map((one) => one.querySelector('strong')?.textContent)).toEqual([
      'You reported it',
      'Studio answered',
      'You rated the answer',
      'Open again',
    ])
  })

  it('say that one waits in the studio, and that the rest could not be read', async () => {
    show([report({ number: null, stands: 'saved' })], { isWhole: false })
    expect(screen.getByText(/could not be read just now/)).toBeTruthy()
    expect(screen.queryByRole('region', { name: 'Your points' })).toBeNull()
    await userEvent.click(row())
    expect(screen.getByText(/It is safe in the studio/)).toBeTruthy()
  })

  it('show twenty, and more when asked', async () => {
    show(Array.from({ length: 23 }, (_, nth) => report({ id: `report-${nth}`, number: nth + 1 })))
    const list = () => screen.getByRole('list', { name: 'Your reports' }).children
    expect(list()).toHaveLength(20)
    await userEvent.click(screen.getByRole('button', { name: 'Show 3 more' }))
    expect(list()).toHaveLength(23)
  })
})

describe('the stars', () => {
  it('go out with one press, and four or five settle it', async () => {
    const { client, onChanged } = show([answered()])
    await userEvent.click(row())
    await userEvent.click(screen.getByRole('button', { name: '4 stars' }))
    expect(client.star).toHaveBeenCalledWith(12, { given: 4, words: null })
    expect(screen.queryByLabelText('What is still missing?')).toBeNull()
    expect(screen.getByRole('button', { name: 'Change' })).toBeTruthy()
    expect(onChanged).toHaveBeenCalled()
  })

  it('below four ask what is missing, and send the words with them', async () => {
    const { client } = show([answered()])
    await userEvent.click(row())
    await userEvent.click(screen.getByRole('button', { name: '2 stars' }))
    expect(client.star).toHaveBeenLastCalledWith(12, { given: 2, words: null })
    await userEvent.type(screen.getByLabelText('What is still missing?'), 'Still.')
    expect(screen.getByText('With your words it is opened again.')).toBeTruthy()
    await userEvent.click(screen.getByRole('button', { name: 'Send' }))
    expect(client.star).toHaveBeenLastCalledWith(12, { given: 2, words: 'Still.' })
  })

  it('say so when they did not arrive, and can be pressed again', async () => {
    const { client } = show([answered()])
    client.star.mockResolvedValueOnce({
      ok: false,
      status: 0,
      error: { error: 'away', code: 'unavailable' },
    } as never)
    await userEvent.click(row())
    await userEvent.click(screen.getByRole('button', { name: '5 stars' }))
    expect(screen.getByRole('alert').textContent).toContain('did not arrive')
    await userEvent.click(screen.getByRole('button', { name: '5 stars' }))
    expect(screen.getByRole('button', { name: 'Change' })).toBeTruthy()
  })
})
