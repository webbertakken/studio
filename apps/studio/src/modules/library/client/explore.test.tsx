// Rules: information-architecture.md (Explore): everyone's work on one wall, a burst as one stack, found by maker, kind
// and words; a work opens beside the wall, which stays where it is; a song plays from its tile.
import { screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { useEffect } from 'react'
import { describe, expect, it, vi } from 'vitest'
import { createNowPlaying } from '../../../design/audio/nowPlaying'
import type { LibraryItem } from '../../../shared/library'
import { Bursts, type LibraryBurstPage } from '../../../shared/libraryBursts'
import { allowModalDialogs } from '../../../test/modalDialogs'
import { renderInRouter } from '../../../test/renderInRouter'
import type { MeshViewerProps } from '../../make/client/viewer/MeshViewer'
import { Explore } from './Explore'
import type { ExploreApi, ExploreFilter } from './exploreApi'

allowModalDialogs()

const now = new Date('2026-12-22T12:00:00Z')

const item = (id: string, overrides: Partial<LibraryItem> = {}): LibraryItem => ({
  id,
  kind: 'picture',
  title: `A picture ${id}`,
  prompt: `Picture ${id}`,
  maker: { id: 'u2', name: 'Bo' },
  project: '__prototype__',
  model: 'z-image-turbo',
  machine: null,
  madeAt: '2026-12-22T11:00:00.000Z',
  asset: `__prototype__/image/${id}`,
  file: `/files/${id}`,
  face: `/faces/${id}`,
  width: 1360,
  height: 1024,
  wantsPoster: false,
  ...overrides,
})

const door = (id: string) =>
  item(id, { title: `A door ${id}`, prompt: 'A tiny pixel sprite of a door' })
const model = (overrides: Partial<LibraryItem> = {}): LibraryItem =>
  item('model.m', { kind: 'model', title: null, prompt: null, face: null, ...overrides })
const fox = item('picture.fox', { title: 'A red fox', prompt: 'A red fox' })
const song = item('song.s', {
  kind: 'song',
  title: 'Harbour Lights',
  prompt: 'slow piano',
  maker: { id: 'u1', name: 'Ada' },
})
const doors = [door('picture.d3'), door('picture.d2'), door('picture.d1')]

const pageOf = (items: LibraryItem[], next: string | null = null): LibraryBurstPage => ({
  bursts: Bursts.of(items),
  next,
})

const apiOf = (
  pages: Record<string, LibraryBurstPage> = {},
  items: LibraryItem[] = [],
): ExploreApi => ({
  bursts: vi.fn(async (_filter: ExploreFilter, cursor?: string) => {
    const page = pages[cursor ?? '']
    return page
      ? { ok: true as const, value: page }
      : { ok: false as const, status: 500, error: { error: 'down', code: 'internal' as const } }
  }),
  item: vi.fn(async (id: string) => {
    const found = items.find((each) => each.id === id)
    return found
      ? { ok: true as const, value: found }
      : {
          ok: false as const,
          status: 404,
          error: { error: 'No such asset', code: 'not_found' as const },
        }
  }),
  keepPoster: vi.fn(async (id: string) => ({
    ok: true as const,
    value: model({ id, wantsPoster: false, face: '/faces/drawn', width: 640, height: 640 }),
  })),
})

const people = [
  { id: 'u2', name: 'Bo', email: 'bo@studio.test' },
  { id: 'u1', name: 'Ada', email: 'ada@studio.test' },
  { id: 'u3', name: '', email: 'cleo@studio.test' },
]

const show = (first: LibraryBurstPage, props: Partial<Parameters<typeof Explore>[0]> = {}) =>
  renderInRouter(
    <Explore
      first={first}
      filter={{}}
      me="u1"
      people={people}
      machines={[]}
      selected={undefined}
      api={apiOf()}
      onFilter={vi.fn()}
      onOpen={vi.fn()}
      onClose={vi.fn()}
      now={now}
      Viewer={() => <p>viewer</p>}
      {...props}
    />,
  )

const wall = () => within(screen.getByRole('list', { name: 'Everyone’s work' }))

describe('Explore', () => {
  it('shows a burst as one stack that says how many it holds', async () => {
    await show(pageOf([...doors, fox]))
    expect(
      wall()
        .getAllByRole('link')
        .map((link) => link.textContent),
    ).toEqual(['A door picture.d3Bo · 1 h ago3 works', 'A red foxBo · 1 h ago'])
  })

  it('filters by a person, me first after everyone', async () => {
    const onFilter = vi.fn()
    await show(pageOf([fox]), { onFilter, filter: { kind: 'picture' } })
    const makers = within(screen.getByRole('radiogroup', { name: 'Made by' })).getAllByRole('radio')
    expect(makers.map((radio) => radio.closest('label')?.textContent)).toEqual([
      'Everyone',
      'AYou',
      'BBo',
      'Ccleo',
    ])
    await userEvent.click(screen.getByRole('radio', { name: 'Bo' }))
    expect(onFilter).toHaveBeenCalledWith({ kind: 'picture', maker: 'u2' })
  })

  it('opens a work with every work of its burst beside it', async () => {
    const api = apiOf({}, doors)
    await show(pageOf([...doors, fox]), { selected: 'picture.d1', api })
    const panel = await screen.findByRole('dialog', { name: 'A door picture.d1' })
    const strip = within(panel).getByRole('list', { name: '3 works made together' })
    expect(within(strip).getAllByRole('link')).toHaveLength(3)
    expect(within(strip).getByRole('link', { current: true }).getAttribute('href')).toContain(
      'picture.d1',
    )
    expect(wall().getByRole('link', { current: true }).textContent).toContain('A door picture.d3')
  })

  it('starts a picture of my own from another’s words, and offers no words where there are none', async () => {
    const view = await show(pageOf([fox]), { selected: 'picture.fox' })
    const like = screen.getByRole('link', { name: 'Make one like this' })
    expect(like.getAttribute('href')).toBe('/make?like=picture.fox')
    view.unmount()
    await show(pageOf([song]), { selected: 'song.s' })
    expect(screen.queryByRole('link', { name: 'Make one like this' })).toBeNull()
  })

  it('walks the wall from the open work, and closes', async () => {
    const onOpen = vi.fn()
    const onClose = vi.fn()
    await show(pageOf([...doors, fox, song]), { selected: 'picture.fox', onOpen, onClose })
    await userEvent.click(screen.getByRole('button', { name: 'Newer' }))
    await userEvent.click(screen.getByRole('button', { name: 'Older' }))
    expect(onOpen.mock.calls).toEqual([['picture.d3'], ['song.s']])
    await userEvent.click(screen.getByRole('button', { name: 'Close' }))
    expect(onClose).toHaveBeenCalledOnce()
  })

  it('has nowhere newer to go from the first stack', async () => {
    const onOpen = vi.fn()
    await show(pageOf([fox, song]), { selected: 'picture.fox', onOpen })
    const newer = screen.getByRole('button', { name: 'Newer' })
    expect(newer.getAttribute('aria-disabled')).toBe('true')
    await userEvent.click(newer)
    expect(onOpen).not.toHaveBeenCalled()
    expect(document.activeElement).toBe(newer)
  })

  it('keeps the picture of a 3D model the first time it is shown, and hangs it on the wall', async () => {
    const drawn = new Blob(['drawn'])
    const api = apiOf()
    const Viewer = ({ onShown }: MeshViewerProps) => {
      useEffect(() => onShown?.(async () => drawn), [onShown])
      return <p>viewer</p>
    }
    await show(pageOf([model({ wantsPoster: true })]), { selected: 'model.m', api, Viewer })
    await waitFor(() => expect(api.keepPoster).toHaveBeenCalledExactlyOnceWith('model.m', drawn))
    await waitFor(() =>
      expect(
        wall().getByRole('link', { hidden: true }).querySelector('img')?.getAttribute('src'),
      ).toBe('/faces/drawn'),
    )
  })

  it('asks for no picture of a model that has one', async () => {
    const api = apiOf()
    const Viewer = ({ onShown }: MeshViewerProps) => <p>{onShown ? 'draws' : 'only shows'}</p>
    await show(pageOf([model({ face: '/faces/m' })]), { selected: 'model.m', api, Viewer })
    expect(await screen.findByText('only shows')).toBeDefined()
  })

  it('draws a picture for a song that has none', async () => {
    const complained = vi.spyOn(console, 'error')
    const drawSongPicture = vi.fn(async () => ({ ok: true as const, value: undefined }))
    const bare = item('song.b', { ...song, id: 'song.b', face: null })
    await show(pageOf([bare]), { selected: 'song.b', drawSongPicture })
    await userEvent.click(screen.getByRole('button', { name: 'Draw its picture' }))
    expect(drawSongPicture).toHaveBeenCalledExactlyOnceWith('b')
    expect(await screen.findByText('Its picture is being drawn')).toBeDefined()
    expect(complained).not.toHaveBeenCalled()
  })

  it('plays a song from its tile, the wall’s other songs following', async () => {
    const player = createNowPlaying(null)
    const later = item('song.t', {
      ...song,
      id: 'song.t',
      title: 'Second',
      prompt: 'fast drums',
      file: '/files/t',
    })
    await show(pageOf([song, fox, later]), { player })
    await userEvent.click(screen.getByRole('button', { name: 'Play Harbour Lights' }))
    expect(player.read()).toMatchObject({
      playing: true,
      hasNext: true,
      current: { id: 'song.s', title: 'Harbour Lights', cover: '/faces/song.s' },
    })
    await userEvent.click(screen.getByRole('button', { name: 'Pause Harbour Lights' }))
    expect(player.read().playing).toBe(false)
  })

  it('adds the next page after the wall, a burst going on in its own stack', async () => {
    const api = apiOf({ c1: pageOf([door('picture.d0'), song]) })
    await show(pageOf([fox, ...doors], 'c1'), { api })
    await userEvent.click(screen.getByRole('button', { name: 'Show more' }))
    expect(await screen.findByText('Harbour Lights')).toBeDefined()
    expect(
      wall()
        .getAllByRole('link')
        .map((link) => link.textContent),
    ).toEqual([
      'A red foxBo · 1 h ago',
      'A door picture.d3Bo · 1 h ago4 works',
      'Harbour LightsYou · 1 h agoSong',
    ])
    expect(screen.queryByRole('button', { name: 'Show more' })).toBeNull()
  })

  it('says what an empty wall means', async () => {
    const view = await show(pageOf([]))
    expect(
      screen.getByText('Nothing made yet. What anyone on the team makes lands here.'),
    ).toBeDefined()
    view.unmount()
    await show(pageOf([]), { filter: { maker: 'u2' } })
    expect(screen.getByText('Nothing here from Bo yet.')).toBeDefined()
  })
})
