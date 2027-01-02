// Rules: information-architecture.md (Brainstorm); brainstorming.md (Ideas and pictures, States).
import { render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { describe, expect, it, vi } from 'vitest'
import { ToastProvider } from '../../../shell/toasts'
import { BrainstormCanvas, BrainstormList } from './Brainstorm'
import { BrainstormRefusalError } from './brainstormApi'
import { exploreTextOf } from './parts'
import { aDetail, anIdea, aTakes, aView, fakeApi } from './test/fixtures'
import { shownViewOf } from './views'

vi.mock('@tanstack/react-router', () => ({
  Link: ({ children, className }: { children: React.ReactNode; className: string }) => (
    <a href="#brainstorm" className={className}>
      {children}
    </a>
  ),
}))

const now = new Date('2026-12-12T12:00:00Z')

const canvas = (
  api = fakeApi(),
  over: { view?: 'list' | 'gallery'; detail?: ReturnType<typeof aDetail> } = {},
) => {
  const onMove = vi.fn()
  const onDetailChanged = vi.fn(async () => {})
  render(
    <ToastProvider>
      <BrainstormCanvas
        detail={over.detail ?? aDetail()}
        queryId="q1"
        view={over.view ?? 'list'}
        api={api}
        onMove={onMove}
        onDetailChanged={onDetailChanged}
      />
    </ToastProvider>,
  )
  return { api, onMove, onDetailChanged }
}

describe('BrainstormList', () => {
  it('starts a brainstorm from a question and opens it', async () => {
    const detail = aDetail()
    const start = vi.fn(async () => detail)
    const onOpen = vi.fn()
    render(
      <BrainstormList
        brainstorms={[]}
        api={{ start, remove: vi.fn() }}
        onOpen={onOpen}
        onRemoved={vi.fn()}
        now={now}
      />,
    )
    await userEvent.type(screen.getByLabelText('Prompt'), 'A lively high street')
    await userEvent.click(screen.getByRole('button', { name: /Start brainstorming/ }))
    expect(start).toHaveBeenCalledWith('A lively high street')
    expect(onOpen).toHaveBeenCalledWith(detail)
  })

  it('says a named refusal in the composer (brainstorming.md, States and errors)', async () => {
    const start = vi.fn(async () => {
      throw new BrainstormRefusalError(409, 'brainstormLimit', 'limit')
    })
    render(
      <BrainstormList
        brainstorms={[]}
        api={{ start, remove: vi.fn() }}
        onOpen={vi.fn()}
        onRemoved={vi.fn()}
        now={now}
      />,
    )
    await userEvent.type(screen.getByLabelText('Prompt'), 'Another question')
    await userEvent.click(screen.getByRole('button', { name: /Start brainstorming/ }))
    expect(screen.getByText(/brainstorms/)).toBeTruthy()
  })

  it('removes a brainstorm only on the second, explicit press', async () => {
    const remove = vi.fn(async () => {})
    const onRemoved = vi.fn(async () => {})
    render(
      <BrainstormList
        brainstorms={[{ id: 'b1', title: 'High street', updatedAt: '2026-12-12T11:00:00Z' }]}
        api={{ start: vi.fn(), remove }}
        onOpen={vi.fn()}
        onRemoved={onRemoved}
        now={now}
      />,
    )
    await userEvent.click(screen.getByRole('button', { name: 'Remove High street' }))
    expect(remove).not.toHaveBeenCalled()
    await userEvent.click(screen.getByRole('button', { name: 'Remove for good' }))
    expect(remove).toHaveBeenCalledWith('b1')
    await waitFor(() => expect(onRemoved).toHaveBeenCalled())
  })
})

/** A write that the studio never heard. */
const away = async () => {
  throw new Error('The studio could not be reached')
}

describe('BrainstormList, when the studio is away', () => {
  it('says in the row why a brainstorm could not be removed, and keeps the choice open', async () => {
    const onRemoved = vi.fn(async () => {})
    render(
      <BrainstormList
        brainstorms={[{ id: 'b1', title: 'High street', updatedAt: '2026-12-12T11:00:00Z' }]}
        api={{ start: vi.fn(), remove: away }}
        onOpen={vi.fn()}
        onRemoved={onRemoved}
        now={now}
      />,
    )
    await userEvent.click(screen.getByRole('button', { name: 'Remove High street' }))
    await userEvent.click(screen.getByRole('button', { name: 'Remove for good' }))
    expect((await screen.findByRole('alert')).textContent).toBe('The studio could not be reached')
    expect(screen.getByRole('button', { name: 'Remove for good' })).toHaveProperty(
      'disabled',
      false,
    )
    expect(onRemoved).not.toHaveBeenCalled()
  })
})

describe('BrainstormCanvas, when the studio is away', () => {
  const kept = () =>
    aDetail({
      pins: [{ id: 'p1', queryId: 'q1', view: 'list', text: 'High street', directionTitles: [] }],
      saved: [
        {
          id: 's1',
          queryId: 'q1',
          kind: 'idea',
          idea: anIdea({ id: 'i1', queryId: 'q1', title: 'Night market', body: 'Stalls.' }),
        },
      ],
    })
  const problem = () =>
    within(screen.getByLabelText('Notifications')).findByText('The studio could not be reached')

  it.each([
    ['unpin', async () => userEvent.click(screen.getByRole('button', { name: /^Unpin/ }))],
    [
      'unsave',
      async () => userEvent.click(screen.getByRole('button', { name: 'Remove from Kept' })),
    ],
    ['change', async () => userEvent.selectOptions(screen.getByLabelText('Style'), 'sketch')],
    ['pin', async () => userEvent.click(screen.getByRole('button', { name: 'Pin this view' }))],
  ] as const)('says in a toast that %s failed', async (call, press) => {
    const api = fakeApi()
    api[call].mockImplementation(away)
    const { onDetailChanged } = canvas(api, { detail: kept() })
    await press()
    expect(await problem()).toBeTruthy()
    expect(onDetailChanged).not.toHaveBeenCalled()
  })

  it('says in a toast that a picture could not be asked for again', async () => {
    const [first, ...others] = aView().pictures
    const failed = { ...first!, state: 'failed' as const, imagePath: null }
    const api = fakeApi(aView({ pictures: [failed, ...others] }))
    api.retryPicture.mockImplementation(away)
    canvas(api)
    await userEvent.click(await screen.findByRole('button', { name: /^Make picture, / }))
    expect(await problem()).toBeTruthy()
  })

  it('says in the open picture that it could not be saved, and offers Save again', async () => {
    const api = fakeApi()
    api.save.mockImplementation(away)
    canvas(api)
    const pictures = await screen.findByRole('heading', { name: 'Pictures of answers' })
    await userEvent.click(
      within(pictures.closest('section')!).getByRole('button', { name: 'Wide 1' }),
    )
    const dialog = within(screen.getByRole('dialog', { hidden: true }))
    await userEvent.click(dialog.getByRole('button', { name: 'Save', hidden: true }))
    expect((await dialog.findByRole('alert', { hidden: true })).textContent).toBe(
      'The studio could not be reached',
    )
    expect(dialog.getByRole('button', { name: 'Save', hidden: true })).toBeTruthy()
  })
})

describe('BrainstormCanvas', () => {
  it('reads Directions in order: the pictures, then each direction with its ideas (IA, Brainstorm)', async () => {
    canvas()
    expect(await screen.findByRole('heading', { name: 'Pictures of answers' })).toBeTruthy()
    const directions = screen
      .getAllByRole('listitem')
      .filter((item) => item.classList.contains('direction'))
    expect(directions).toHaveLength(4)
  })

  it('makes a chosen direction the base query', async () => {
    const { onMove } = canvas()
    const view = aView()
    const first = view.directions[0]!
    await userEvent.click(
      (await screen.findAllByRole('button', { name: new RegExp(first.title) }))[0]!,
    )
    expect(onMove).toHaveBeenCalledWith({ q: first.id })
  })

  it('asks a typed query under the base query and moves to it', async () => {
    const api = fakeApi()
    api.ask.mockResolvedValue({ ...aView().query, id: 'typed-1', kind: 'typed' })
    const { onMove } = canvas(api)
    await userEvent.type(screen.getByLabelText('Prompt'), 'What about at night?')
    await userEvent.click(screen.getByRole('button', { name: /^Ask/ }))
    expect(api.ask).toHaveBeenCalledWith('b1', 'q1', 'What about at night?')
    expect(onMove).toHaveBeenCalledWith({ q: 'typed-1' })
  })

  it('explores an idea by its title and first sentence', () => {
    const idea = anIdea({
      id: 'i1',
      queryId: 'q1',
      title: 'Night market',
      body: 'Stalls open at dusk. Lights strung above.',
    })
    expect(exploreTextOf(idea)).toBe('Night market: Stalls open at dusk.')
  })

  it('pins the view shown', async () => {
    const { api, onDetailChanged } = canvas()
    await userEvent.click(screen.getByRole('button', { name: 'Pin this view' }))
    expect(api.pin).toHaveBeenCalledWith('b1', 'q1', 'list')
    await waitFor(() => expect(onDetailChanged).toHaveBeenCalled())
  })

  it('shows the Gallery takes in pairs and changes the angle count', async () => {
    const api = fakeApi(aView({ gallery: aTakes(2) }))
    canvas(api, { view: 'gallery' })
    expect(await screen.findByText('Angle 1')).toBeTruthy()
    expect(screen.getByText('Angle 2')).toBeTruthy()
    expect(screen.getAllByRole('button', { name: 'Angle 1' })).toHaveLength(2)
    await userEvent.click(screen.getByRole('radio', { name: '24' }))
    expect(api.change).toHaveBeenCalledWith('b1', { galleryAngles: 24 })
  })

  it('opens a picture with Save, Explore and Download', async () => {
    canvas()
    const pictures = await screen.findByRole('heading', { name: 'Pictures of answers' })
    const section = pictures.closest('section')!
    await userEvent.click(within(section).getByRole('button', { name: 'Wide 1' }))
    const dialog = screen.getByRole('dialog', { hidden: true })
    expect(within(dialog).getByRole('heading', { name: 'Wide 1', hidden: true })).toBeTruthy()
    for (const name of [/Save/, /Explore/, /Download/])
      expect(
        within(dialog).getByRole(name.source === 'Download' ? 'link' : 'button', {
          name,
          hidden: true,
        }),
      ).toBeTruthy()
  })
})

describe('shownViewOf', () => {
  it('opens Directions unless the address asks for the Gallery; a Map pin opens Directions', () => {
    expect(shownViewOf('gallery')).toBe('gallery')
    expect(shownViewOf('map')).toBe('list')
    expect(shownViewOf(undefined)).toBe('list')
  })
})
