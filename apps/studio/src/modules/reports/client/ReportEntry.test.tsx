// Rules: docs/specs/012-reports/reports.md, Where it opens; My reports.
import { act, cleanup, render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, describe, expect, it } from 'vitest'
import { NewsMark, RailReport, ReportButton } from './ReportEntry'
import { closeReport, reportForm, reportNews } from './reporting'

afterEach(() => {
  cleanup()
  closeReport()
  reportNews.set(0)
})

describe('the ways into a report', () => {
  it.each([
    ['the rail', <RailReport key="rail" />],
    ['a phone', <ReportButton key="phone" />],
    ['a dialog', <ReportButton key="dialog" dialog="A picture" />],
  ])('open the form on a bug from %s', async (_, entry) => {
    render(entry)
    await userEvent.click(screen.getByRole('button', { name: 'Report a bug' }))
    expect(reportForm.get()).toEqual({ isOpen: true, kind: 'bug' })
  })
})

describe('the mark of new answers', () => {
  it('is there while there are any, and says how many', () => {
    const { container } = render(<NewsMark as="count" />)
    expect(container.textContent).toBe('')
    act(() => reportNews.set(2))
    expect(screen.getByText('2 new answers')).toBeTruthy()
  })
})
