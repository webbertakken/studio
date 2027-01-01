// Rules: information-architecture.md (Library): every kind of asset shows by a face of its own, the selected one opens
// in the panel with its maker, and the next page joins the tiles when asked.
import { screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { describe, expect, it, vi } from 'vitest'
import type { LibraryItem, LibraryPage } from '../../../shared/library'
import { renderInRouter } from '../../../test/renderInRouter'
import type { MeshViewerProps } from '../../make/client/viewer/MeshViewer'
import { Library } from './Library'
import type { LibraryApi } from './libraryApi'

const now = new Date('2026-12-22T12:00:00Z')

const item = (id: string, overrides: Partial<LibraryItem> = {}): LibraryItem => ({
  id,
  kind: 'picture',
  title: `A picture ${id}`,
  prompt: `A picture ${id}`,
  maker: { id: 'u1', name: 'Jay' },
  project: '__prototype__',
  model: 'z-image-turbo',
  machine: 'w1',
  madeAt: '2026-12-22T11:00:00.000Z',
  asset: `__prototype__/image/${id}`,
  file: `/files/${id}`,
  face: `/faces/${id}`,
  width: null,
  height: null,
  wantsPoster: false,
  ...overrides,
})

const harbour = item('picture.a', { title: 'A harbour', prompt: 'A harbour' })
const model = item('model.m', {
  kind: 'model',
  title: null,
  prompt: null,
  asset: '__prototype__/mesh/m',
})
const song = item('song.s', {
  kind: 'song',
  title: 'Harbour Lights',
  prompt: 'slow piano over rain',
  maker: null,
})
const sound = item('sound.x', { kind: 'sound', title: 'A bell', face: null })

const apiOf = (pages: Record<string, LibraryPage> = {}, items: LibraryItem[] = []): LibraryApi => ({
  page: vi.fn(async (_filter, cursor?: string) => {
    const page = pages[cursor ?? '']
    return page
      ? { ok: true as const, value: page }
      : { ok: false as const, status: 500, error: { error: 'down', code: 'internal' as const } }
  }),
  keepPoster: vi.fn(),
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
})

const Viewer = ({ modelPath, label }: MeshViewerProps) => <p>{`viewer ${modelPath} ${label}`}</p>

const show = (
  first: LibraryPage,
  {
    selected,
    api = apiOf(),
    onFilter = vi.fn(),
  }: { selected?: string; api?: LibraryApi; onFilter?: () => void } = {},
) =>
  renderInRouter(
    <Library
      first={first}
      filter={{}}
      selected={selected}
      machines={[{ id: 'w1', machineName: 'Weaver' }]}
      api={api}
      onFilter={onFilter}
      now={now}
      Viewer={Viewer}
    />,
  )

const pictureSources = () =>
  [...document.querySelectorAll('img')].map((image) => image.getAttribute('src'))

describe('Library', () => {
  it('shows every kind by a face of its own, never a model or a song as a picture', async () => {
    await show({ items: [harbour, model, song, sound], next: null })
    const tiles = within(screen.getByRole('list', { name: 'Library' })).getAllByRole('link')
    expect(tiles.map((tile) => tile.textContent)).toEqual([
      'A harbour1 h ago',
      '3D model1 h ago3D',
      'Harbour Lights1 h agoSong',
      'A bell1 h agoSound',
    ])
    expect(pictureSources()).toEqual(['/faces/picture.a', '/faces/model.m', '/faces/song.s'])
  })

  it('opens the selected asset with its maker, machine and actions', async () => {
    await show({ items: [harbour], next: null }, { selected: 'picture.a' })
    const panel = screen.getByRole('complementary', { name: 'A harbour' })
    expect(within(panel).getByText('Jay')).toBeDefined()
    expect(within(panel).getByText('Weaver')).toBeDefined()
    expect(within(panel).getByRole('link', { name: 'Download' }).getAttribute('href')).toBe(
      '/files/picture.a',
    )
  })

  it.each([
    [harbour, '/?v=a'],
    [model, '/?mode=3d&run=m'],
    [song, undefined],
  ])('goes on in Make with $title', async (made, address) => {
    await show({ items: [made], next: null }, { selected: made.id })
    expect(screen.queryByRole('link', { name: 'Open in Make' })?.getAttribute('href')).toBe(address)
  })

  it('gives the focus back to the tile of the asset it closes', async () => {
    await show({ items: [harbour, model], next: null }, { selected: 'model.m' })

    await userEvent.click(screen.getByRole('link', { name: 'Close' }))

    const tiles = within(screen.getByRole('list', { name: 'Library' })).getAllByRole('link')
    expect(document.activeElement).toBe(tiles[1])
  })

  it('is called by the first clause of its words, with every word in its facts', async () => {
    const prompt = 'A paper boat, folded from a map. It drifts on a calm lake at sunrise'
    await show(
      { items: [item('picture.b', { title: prompt, prompt })], next: null },
      { selected: 'picture.b' },
    )
    const panel = screen.getByRole('complementary', { name: 'A paper boat' })
    expect(within(panel).getByText(prompt)).toBeDefined()
  })

  it('turns a 3D model in the viewer and plays a song', async () => {
    const view = await show({ items: [model, song], next: null }, { selected: 'model.m' })
    expect(await screen.findByText('viewer /files/model.m 3D model by Jay')).toBeDefined()
    view.unmount()
    await show({ items: [model, song], next: null }, { selected: 'song.s' })
    const panel = screen.getByRole('complementary', { name: 'Harbour Lights' })
    expect(panel.querySelector('audio')?.getAttribute('src')).toBe('/files/song.s')
    expect(within(panel).queryByText('Made by')).toBeNull()
    expect(within(panel).getByText('slow piano over rain')).toBeDefined()
  })

  it('reads a selected asset that is not on the pages shown', async () => {
    const api = apiOf({}, [sound])
    await show({ items: [harbour], next: null }, { selected: 'sound.x', api })
    expect(await screen.findByRole('complementary', { name: 'A bell' })).toBeDefined()
    expect(api.item).toHaveBeenCalledWith('sound.x')
  })

  it('shows the next page when asked, until there is none', async () => {
    const api = apiOf({ c1: { items: [sound], next: null } })
    await show({ items: [harbour], next: 'c1' }, { api })
    await userEvent.click(screen.getByRole('button', { name: 'Show more' }))
    expect(await screen.findByText('A bell')).toBeDefined()
    expect(api.page).toHaveBeenCalledWith({}, 'c1')
    expect(screen.queryByRole('button', { name: 'Show more' })).toBeNull()
  })

  it('says when the next page could not be read, and tries again', async () => {
    const api = apiOf()
    await show({ items: [harbour], next: 'c1' }, { api })
    await userEvent.click(screen.getByRole('button', { name: 'Show more' }))
    expect(await screen.findByText('The next page could not be read.')).toBeDefined()
    expect(screen.getByRole('button', { name: 'Show more' })).toBeDefined()
  })

  it('filters by kind through the address', async () => {
    const onFilter = vi.fn()
    await show({ items: [harbour], next: null }, { onFilter })
    await userEvent.click(screen.getByRole('radio', { name: '3D' }))
    expect(onFilter).toHaveBeenCalledWith({ kind: 'model' })
  })
})
