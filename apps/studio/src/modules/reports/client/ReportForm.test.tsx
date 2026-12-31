// Rules: docs/specs/012-reports/reports.md, The form.
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { ReportSent } from '../../../shared/reports/reportsApi'
import { allowModalDialogs } from '../../../test/modalDialogs'
import type { EncodedScreenshot } from './capture/screenshot'
import type { SendOutcome } from './outbox'
import { ReportForm } from './ReportForm'
import { closeReport, openReport } from './reporting'

const shot = (name: string): EncodedScreenshot => ({
  contentType: 'image/webp',
  data: name,
  bytes: 9,
  previewUrl: `data:image/webp;base64,${name}`,
})

const PICTURE = 'What goes along: the page as it was seen'

const setUp = (outcome: SendOutcome = { is: 'sent' }) => {
  const sent: ReportSent[] = []
  const pages: ((shot: EncodedScreenshot) => void)[] = []
  const send = vi.fn(async (report: ReportSent) => {
    sent.push(report)
    return outcome
  })
  const ofPage = vi.fn(() => new Promise<EncodedScreenshot>((resolve) => pages.push(resolve)))
  const ofFile = vi.fn(async (file: Blob) => shot(`file${file.size}`))
  const onReports = vi.fn()
  render(<ReportForm onReports={onReports} send={send} take={{ ofPage, ofFile }} />)
  /** Lets the picture of the page be there. */
  const takeShot = async (name = 'page') => {
    await waitFor(() => expect(pages.length).toBeGreaterThan(0))
    await act(async () => pages.shift()?.(shot(name)))
  }
  return { sent, send, ofPage, ofFile, onReports, takeShot }
}

const open = (kind?: 'bug' | 'idea') => act(async () => openReport(kind))
const title = () => screen.getByLabelText<HTMLInputElement>('What went wrong?')

beforeEach(() => {
  allowModalDialogs()
  vi.stubGlobal('matchMedia', (query: string) => ({ matches: query === '(pointer: fine)' }))
  vi.stubGlobal('fetch', async () =>
    Response.json({ error: 'Sign in first', code: 'signed_out' }, { status: 401 }),
  )
})
afterEach(async () => {
  await act(async () => closeReport())
  cleanup()
  localStorage.clear()
  vi.unstubAllGlobals()
})

describe('the form of a report', () => {
  it('opens on its first words, and sends them with the picture of the page', async () => {
    const { sent, takeShot } = setUp()
    await open()
    expect(document.activeElement).toBe(title())
    await takeShot()
    await userEvent.type(title(), ' It jumps ')
    await userEvent.type(screen.getByLabelText(/More about it/), 'After a reload.')
    await userEvent.click(screen.getByRole('button', { name: 'Send report' }))
    expect(sent).toMatchObject([
      {
        kind: 'bug',
        title: 'It jumps',
        details: 'After a reload.',
        page: '/',
        picture: { data: shot('page').previewUrl, source: 'captured' },
      },
    ])
    expect(sent[0]?.id).toMatch(/^[\w-]{8,64}$/)
    expect(document.activeElement?.textContent).toBe('Thank you, it is in.')
  })

  it('asks for a title, and sends nothing without', async () => {
    const { send } = setUp()
    await open()
    await userEvent.click(screen.getByRole('button', { name: 'Send report' }))
    expect(screen.getByRole('alert').textContent).toContain('Say in a few words')
    expect(document.activeElement).toBe(title())
    expect(send).not.toHaveBeenCalled()
  })

  it('takes words while the picture is made, and a press to send waits for it', async () => {
    const { sent, takeShot } = setUp()
    await open()
    await userEvent.type(title(), 'It jumps')
    await userEvent.click(screen.getByRole('button', { name: 'Send report' }))
    expect(screen.getByRole('button', { name: 'Sending…' })).toBeTruthy()
    expect(sent).toEqual([])
    await takeShot()
    await waitFor(() => expect(sent).toHaveLength(1))
    expect(sent[0]?.picture?.data).toBe(shot('page').previewUrl)
  })

  it('sends nothing once it was closed while it waited', async () => {
    const { send, takeShot } = setUp()
    await open()
    await userEvent.type(title(), 'It jumps')
    await userEvent.click(screen.getByRole('button', { name: 'Send report' }))
    await act(async () => closeReport())
    await takeShot()
    expect(send).not.toHaveBeenCalled()
  })

  it('keeps what was written when it is closed, and takes the page anew', async () => {
    const { ofPage, takeShot } = setUp()
    await open()
    await takeShot()
    await userEvent.type(title(), 'It jumps')
    await userEvent.click(screen.getByRole('button', { name: 'Close' }))
    await open()
    expect(title().value).toBe('It jumps')
    await waitFor(() => expect(ofPage).toHaveBeenCalledTimes(2))
  })

  it('sends without a picture once that is removed', async () => {
    const { sent, takeShot } = setUp()
    await open()
    await takeShot()
    await userEvent.type(title(), 'It jumps')
    await userEvent.click(screen.getByRole('button', { name: 'Remove' }))
    expect(screen.queryByAltText(PICTURE)).toBeNull()
    await userEvent.click(screen.getByRole('button', { name: 'Send report' }))
    expect(sent[0]?.picture).toBeNull()
  })

  it('takes a picture that is pasted, which stands above one of the page that comes later', async () => {
    const { sent, takeShot } = setUp()
    await open()
    await userEvent.type(title(), 'It jumps')
    const file = new File(['four'], 'seen.png', { type: 'image/png' })
    await act(async () => fireEvent.paste(title(), { clipboardData: { files: [file] } }))
    await takeShot()
    await userEvent.click(screen.getByRole('button', { name: 'Send report' }))
    expect(sent[0]?.picture).toEqual({ data: shot('file4').previewUrl, source: 'uploaded' })
  })

  it('says so when a file is no picture', async () => {
    const { ofFile } = setUp()
    await open()
    const file = new File(['x'], 'notes.pdf', { type: 'application/pdf' })
    await act(async () => fireEvent.drop(title(), { dataTransfer: { files: [file] } }))
    expect(await screen.findByText(/no picture the studio takes/)).toBeTruthy()
    expect(ofFile).not.toHaveBeenCalled()
  })

  it('starts without a picture once somebody chose so on this device', async () => {
    const { ofPage, takeShot } = setUp()
    await open()
    await takeShot()
    await userEvent.click(screen.getByRole('switch', { name: 'Start each report with a picture' }))
    await act(async () => closeReport())
    await open()
    expect(screen.getByText('No picture goes along.')).toBeTruthy()
    expect(ofPage).toHaveBeenCalledTimes(1)
  })

  it('shows all that goes along, and asks to leave out personal information', async () => {
    setUp()
    await open()
    expect(screen.getByText(/Please leave out personal information/)).toBeTruthy()
    expect(screen.getByText(/^What goes along by itself/)).toBeTruthy()
    expect(screen.getByText('Viewport')).toBeTruthy()
    expect(screen.getByText('User agent')).toBeTruthy()
  })

  it('keeps the words and says why when the report is refused', async () => {
    const { takeShot } = setUp({ is: 'refused', why: 'title has to be shorter' })
    await open()
    await takeShot()
    await userEvent.type(title(), 'It jumps')
    await userEvent.click(screen.getByRole('button', { name: 'Send report' }))
    expect((await screen.findByRole('alert')).textContent).toBe('title has to be shorter')
    expect(title().value).toBe('It jumps')
  })

  it('says that it waits on the device, or in the page when the device keeps nothing', async () => {
    const { takeShot, onReports } = setUp({ is: 'waiting', isKept: false })
    await open('idea')
    await takeShot()
    await userEvent.type(screen.getByLabelText('What could be better?'), 'Sort by date')
    await userEvent.click(screen.getByRole('button', { name: 'Send idea' }))
    expect(await screen.findByText(/keep this page open until then/)).toBeTruthy()
    await userEvent.click(screen.getByRole('button', { name: 'My reports' }))
    expect(onReports).toHaveBeenCalledOnce()
  })
})
