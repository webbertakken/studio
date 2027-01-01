// Rules: information-architecture.md (Make): a picture pasted, or dropped anywhere on the page, starts a work.
import { createEvent, fireEvent, render, screen } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { usePictureHanded } from './usePictureHanded'

const picture = new File(['p'], 'p.png', { type: 'image/png' })
const notes = new File(['n'], 'n.txt', { type: 'text/plain' })
const onPicture = vi.fn<(file: File) => void>()

const Page = ({ listens = true, dialog = false }: { listens?: boolean; dialog?: boolean }) => (
  <main>
    {usePictureHanded(onPicture, listens) ? 'held' : 'at rest'}
    <dialog open={dialog} />
  </main>
)

const files = (...given: File[]) => ({
  files: given,
  items: given.map(({ type }) => ({ kind: 'file', type })),
  types: ['Files'],
})

/** Whether the page took the event, so that the browser does nothing of its own. */
const isTaken = (event: Event) => !fireEvent(screen.getByRole('main'), event)
const drop = (...given: File[]) =>
  isTaken(createEvent.drop(screen.getByRole('main'), { dataTransfer: files(...given) }))
const paste = (clipboardData: object) =>
  isTaken(createEvent.paste(screen.getByRole('main'), { clipboardData }))

beforeEach(() => onPicture.mockClear())

describe('a picture handed to the page', () => {
  it('is taken when it is pasted or dropped', () => {
    render(<Page />)
    expect(paste(files(picture))).toBe(true)
    expect(drop(notes, picture)).toBe(true)
    expect(onPicture.mock.calls).toEqual([[picture], [picture]])
  })

  it('leaves pasted words alone, also when they bring a picture of themselves', () => {
    render(<Page />)
    expect(paste({ files: [], items: [], types: ['text/plain'] })).toBe(false)
    expect(paste({ ...files(picture), types: ['text/plain', 'Files'] })).toBe(false)
    expect(onPicture).not.toHaveBeenCalled()
  })

  it('never lets a dropped file take the place of the studio', () => {
    render(<Page />)
    expect(drop(notes)).toBe(true)
    expect(onPicture).not.toHaveBeenCalled()
  })

  it('says while a picture is held over the page, and not of another file', () => {
    render(<Page />)
    const main = screen.getByRole('main')
    fireEvent.dragOver(main, { dataTransfer: files(notes) })
    expect(main.textContent).toBe('at rest')
    fireEvent.dragOver(main, { dataTransfer: files(picture) })
    expect(main.textContent).toBe('held')
    fireEvent.dragLeave(main, { relatedTarget: null })
    expect(main.textContent).toBe('at rest')
  })

  it('is left to the dialog that lies over the page, and while the page does not listen', () => {
    const { rerender } = render(<Page dialog />)
    expect(drop(picture)).toBe(false)
    expect(paste(files(picture))).toBe(false)
    rerender(<Page listens={false} />)
    expect(drop(picture)).toBe(false)
    expect(onPicture).not.toHaveBeenCalled()
  })
})
