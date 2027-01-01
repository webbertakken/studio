// Rules: information-architecture.md (Make: modes, Edit, SVG, Sound, Music).
import { act, render, renderHook, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { SfxJobRecord } from '../../../shared/sfx/jobs'
import type { PlaygroundImage, PlaygroundSvg } from '../../../shared/types/playground'
import { pictureParameters } from '../../../test/pictureParameters'
import type { Song } from './audioApi'
import { audioPathOf, songPathOf, soundPathOf } from './audioApi'
import { SoundMode } from './AudioModes'
import {
  COMPOSITE_TRIES,
  compositableEdits,
  useCompositeLanded,
} from './editing/useCompositeLanded'
import { boxOf, EditMode, editShapeOf, KEY_STEP, nudged, roleOfEdit, TAP_SIZE } from './EditMode'
import { ModeBar, setupWords } from './ModeBar'
import { SONG_POLL_MS, useSongNews } from './MusicMode'
import type { PlaygroundApi } from './playgroundApi'
import { SvgMode } from './SvgMode'

vi.mock('@tanstack/react-router', () => ({
  Link: ({
    to,
    children,
    className,
  }: {
    to: string
    children: React.ReactNode
    className: string
  }) => (
    <a href={to} className={className}>
      {children}
    </a>
  ),
}))

const now = new Date('2026-12-12T12:00:00Z')
const ok = <Value,>(value: Value) => ({ ok: true as const, value })

const image = (id: string, overrides: Partial<PlaygroundImage> = {}): PlaygroundImage => ({
  id,
  parentId: null,
  origin: 'generate',
  prompt: `prompt ${id}`,
  role: 'generate',
  modelId: 'z-image-turbo',
  route: 'local',
  status: 'done',
  error: null,
  asset: `__prototype__/image/${id}`,
  picturePath: `/api/v1/playground/images/${id}/picture`,
  width: 1000,
  height: 500,
  estimateMicroUsd: 0,
  shape: null,
  startedAt: null,
  createdAt: '2026-12-12T10:00:00Z',
  ...overrides,
})

const api = (overrides: Partial<PlaygroundApi> = {}): PlaygroundApi => ({
  generate: vi.fn(),
  iterate: vi.fn(),
  upload: vi.fn(),
  edit: vi.fn(async () => ok({ image: image('e', { parentId: 'a', status: 'pending' }) })),
  composite: vi.fn(async () => ok({ image: image('e') })),
  create3d: vi.fn(),
  draw: vi.fn(),
  askAgain: vi.fn(),
  runAgain: vi.fn(),
  ...overrides,
})

afterEach(() => vi.useRealTimers())

describe('ModeBar', () => {
  it('names the modes that need setup in one link (IA, Make: modes that need setup)', () => {
    expect(setupWords(['music'])).toBe('Music needs setup')
    expect(setupWords(['sound', 'music'])).toBe('Sound and Music need setup')
    expect(setupWords(['svg', 'sound', 'music'])).toBe('SVG, Sound and Music need setup')
  })

  it('offers the ready modes and links setup to keys for Sound and Music', async () => {
    const onPick = vi.fn()
    render(
      <ModeBar
        modes={{ ready: ['image', 'edit', 'svg'], needsSetup: ['sound', 'music'] }}
        shown="image"
        onPick={onPick}
      />,
    )
    expect(screen.getByRole<HTMLInputElement>('radio', { name: 'Image' }).checked).toBe(true)
    await userEvent.click(screen.getByRole('radio', { name: 'Edit' }))
    expect(onPick).toHaveBeenCalledWith('edit')
    expect(
      screen.getByRole('link', { name: 'Sound and Music need setup' }).getAttribute('href'),
    ).toBe('/settings/keys')
  })

  it('shows nothing when Image alone can run and nothing needs setup', () => {
    const { container } = render(
      <ModeBar modes={{ ready: ['image'], needsSetup: [] }} shown="image" onPick={vi.fn()} />,
    )
    expect(container.innerHTML).toBe('')
  })
})

describe('Edit shapes', () => {
  it('takes the thing away for a prompt that starts with remove or delete (IA, Make: Edit)', () => {
    expect(roleOfEdit('remove the bicycle')).toBe('remove')
    expect(roleOfEdit('  Delete the sign')).toBe('remove')
    expect(roleOfEdit('make the bicycle red')).toBe('change')
    expect(roleOfEdit('removed nothing')).toBe('change')
  })

  it('draws a drag as its box and a tap as a shape centred on it', () => {
    const drag = boxOf({ x: 0.6, y: 0.5 }, { x: 0.2, y: 0.1 })
    expect([drag.x, drag.y]).toEqual([0.2, 0.1])
    expect(drag.width).toBeCloseTo(0.4)
    expect(drag.height).toBeCloseTo(0.4)
    const tap = boxOf({ x: 0.5, y: 0.5 }, { x: 0.505, y: 0.5 })
    expect(tap.width).toBe(TAP_SIZE)
    expect(tap.x).toBeCloseTo(0.405)
    expect(boxOf({ x: 0.99, y: 0.99 }, { x: 0.99, y: 0.99 })).toMatchObject({ x: 0.8, y: 0.8 })
  })

  it('moves the shape by arrows and sizes it with Shift, inside the picture', () => {
    const box = { x: 0.1, y: 0.1, width: 0.2, height: 0.2 }
    expect(nudged(box, 'ArrowRight', false).x).toBeCloseTo(0.1 + KEY_STEP)
    expect(nudged(box, 'ArrowDown', true).height).toBeCloseTo(0.2 + KEY_STEP)
    expect(nudged({ ...box, x: 0.8 }, 'ArrowRight', false).x).toBeCloseTo(0.8)
  })

  it('sends an ellipse with its prompt and what it does', () => {
    expect(editShapeOf({ x: 0.1, y: 0.2, width: 0.3, height: 0.4 }, 'remove the cat')).toEqual({
      id: 'edit',
      kind: 'circle',
      x: 0.1,
      y: 0.2,
      width: 0.3,
      height: 0.4,
      side: 'left',
      prompt: 'remove the cat',
      operation: 'remove',
    })
  })
})

describe('EditMode', () => {
  const props = {
    chosenId: 'a',
    defaults: { generate: 'z-image-turbo', change: 'qwen-image-edit-2511', remove: null },
    onPick: vi.fn(),
    onNew: vi.fn(),
    now,
  }

  it('asks which picture to edit while none is chosen, each work once by its newest picture', async () => {
    const onPick = vi.fn()
    render(
      <EditMode
        {...props}
        chosenId={undefined}
        images={[
          image('a', { prompt: 'A harbour, at dusk' }),
          image('b', { parentId: 'a', createdAt: '2026-12-12T11:00:00Z' }),
          image('broken', { status: 'failed', picturePath: null }),
        ]}
        api={api()}
        onPick={onPick}
        onStarted={vi.fn()}
      />,
    )
    const choice = within(screen.getByRole('region', { name: 'Your pictures' }))
    expect(choice.getAllByRole('button')).toHaveLength(1)
    await userEvent.click(choice.getByRole('button', { name: /A harbour 2 versions/ }))
    expect(onPick).toHaveBeenCalledWith('b')
  })

  it("edits a picture of the maker's own, and says why one is refused", async () => {
    const upload = vi
      .fn()
      .mockResolvedValueOnce({
        ok: false,
        status: 413,
        error: { error: 'The picture is too large', code: 'refused' },
      })
      .mockResolvedValueOnce(ok({ image: image('own') }))
    const onStarted = vi.fn(async () => {})
    render(
      <EditMode
        {...props}
        chosenId={undefined}
        images={[]}
        api={api({ upload })}
        onStarted={onStarted}
      />,
    )
    const own = new File(['png'], 'own.png', { type: 'image/png' })
    await userEvent.upload(screen.getByLabelText('Edit a picture of your own'), own)
    expect(screen.getByText('The picture is too large')).toBeTruthy()
    await userEvent.upload(screen.getByLabelText('Edit a picture of your own'), own)
    expect(onStarted).toHaveBeenCalledWith(expect.objectContaining({ id: 'own' }))
  })

  it('says there is nothing to edit in a picture that has not landed', () => {
    render(
      <EditMode
        {...props}
        images={[image('a', { status: 'pending', picturePath: null })]}
        api={api()}
        onStarted={vi.fn()}
      />,
    )
    expect(screen.getByRole('heading', { name: 'Nothing to edit yet.' })).toBeTruthy()
  })

  it('asks for a shape before it edits (IA, Make: a refusal is said in the composer)', async () => {
    const edits = api()
    render(
      <EditMode
        {...props}
        images={[image('a')]}
        api={edits}
        onStarted={vi.fn()}
        renderMask={vi.fn()}
      />,
    )
    await userEvent.type(screen.getByLabelText('Prompt'), 'make it red')
    await userEvent.click(screen.getByRole('button', { name: /Make version 2/ }))
    expect(screen.getByText(/Draw a shape on the picture first/)).toBeTruthy()
    expect(edits.edit).not.toHaveBeenCalled()
  })

  it('places a shape by keyboard and edits the picture in focus as the next version', async () => {
    const edits = api()
    const onStarted = vi.fn(async () => {})
    const mask = new Blob(['mask'])
    const renderMask = vi.fn(async () => mask)
    render(
      <EditMode
        {...props}
        images={[image('a')]}
        api={edits}
        onStarted={onStarted}
        renderMask={renderMask}
      />,
    )
    screen.getByRole('button', { name: /Draw the shape to edit/ }).focus()
    await userEvent.keyboard('{Enter}')
    expect(screen.getByRole('button', { name: 'Clear shape' })).toBeTruthy()
    await userEvent.type(screen.getByLabelText('Prompt'), 'remove the boat')
    await userEvent.click(screen.getByRole('button', { name: /Make version 2/ }))
    expect(renderMask).toHaveBeenCalledWith(
      expect.objectContaining({ kind: 'circle', operation: 'remove' }),
      1000,
      500,
    )
    expect(edits.edit).toHaveBeenCalledWith(
      'a',
      expect.objectContaining({ prompt: 'remove the boat', role: 'remove' }),
      mask,
    )
    expect(onStarted).toHaveBeenCalled()
  })

  it('offers the parameters of the model the prompt runs, and edits with the values typed', async () => {
    const edits = api()
    render(
      <EditMode
        {...props}
        images={[image('a')]}
        api={edits}
        parameters={{
          byModel: { 'qwen-image-edit-2511': pictureParameters() },
          setDefault: vi.fn(async () => null),
        }}
        onStarted={vi.fn(async () => {})}
        renderMask={vi.fn(async () => new Blob(['mask']))}
      />,
    )
    await userEvent.type(screen.getByLabelText('Prompt'), 'remove the boat')
    expect(screen.queryByRole('button', { name: /^Options/ })).toBeNull()
    await userEvent.clear(screen.getByLabelText('Prompt'))
    await userEvent.type(screen.getByLabelText('Prompt'), 'make the boat red')
    await userEvent.click(screen.getByRole('button', { name: 'Options' }))
    await userEvent.type(screen.getByLabelText('Steps'), '6')
    screen.getByRole('button', { name: /Draw the shape to edit/ }).focus()
    await userEvent.keyboard('{Enter}')
    await userEvent.click(screen.getByRole('button', { name: /Make version 2/ }))
    expect(edits.edit).toHaveBeenCalledWith(
      'a',
      expect.objectContaining({ role: 'change', parameters: { steps: 6 } }),
      expect.any(Blob),
    )
  })
})

describe('landed edits', () => {
  const shape = editShapeOf({ x: 0.1, y: 0.1, width: 0.2, height: 0.2 }, 'make it red')
  const landed = image('e', { parentId: 'a', origin: 'edit', status: 'landed', shape })

  it('composites a landed edit onto the picture it edits (IA, Make: Edit, once)', () => {
    expect(compositableEdits([image('a'), landed])).toEqual([
      {
        edit: 'e',
        picture: { url: '/api/v1/playground/images/a/picture', width: 1000, height: 500 },
        patch: { url: '/api/v1/playground/images/e/picture', shape },
      },
    ])
    expect(compositableEdits([landed])).toEqual([])
    expect(compositableEdits([image('a'), { ...landed, status: 'done' }])).toEqual([])
  })

  it('stores the composite once, and tries a failing one at most COMPOSITE_TRIES times', async () => {
    const blob = new Blob(['webp'])
    const composite = vi.fn(async () => blob)
    const calls = api()
    const onStored = vi.fn(async () => {})
    const { rerender } = renderHook(
      ({ images }) => useCompositeLanded(images, calls, onStored, composite),
      { initialProps: { images: [image('a'), landed] } },
    )
    await waitFor(() => expect(onStored).toHaveBeenCalled())
    rerender({ images: [image('a'), { ...landed }] })
    expect(calls.composite).toHaveBeenCalledTimes(1)
    expect(calls.composite).toHaveBeenCalledWith('e', blob)

    const failing = vi.fn(async () => {
      throw new Error('decode')
    })
    const second = renderHook(
      ({ images }) => useCompositeLanded(images, calls, onStored, failing),
      { initialProps: { images: [image('a'), landed] } },
    )
    for (let round = 0; round < COMPOSITE_TRIES + 2; round += 1) {
      await act(async () => {})
      second.rerender({ images: [image('a'), { ...landed }] })
    }
    expect(failing).toHaveBeenCalledTimes(COMPOSITE_TRIES)
  })
})

describe('SvgMode', () => {
  const drawing = (id: string, overrides: Partial<PlaygroundSvg> = {}): PlaygroundSvg => ({
    id,
    modelId: 'starvector',
    temperature: 0.5,
    status: 'done',
    error: null,
    drawingPath: `/api/v1/playground/svgs/${id}/drawing`,
    startedAt: null,
    createdAt: '2026-12-12T11:00:00Z',
    settledAt: '2026-12-12T11:01:00Z',
    ...overrides,
  })

  const moves = { onPick: vi.fn(), onRun: vi.fn(), onNew: vi.fn() }

  it('chooses the picture to draw, with the drawings made before under it', async () => {
    const onPick = vi.fn()
    const onRun = vi.fn()
    render(
      <SvgMode
        {...moves}
        drawings={[drawing('s1')]}
        images={[image('a', { prompt: 'A harbour' })]}
        chosenId={undefined}
        runId={undefined}
        api={api()}
        onPick={onPick}
        onRun={onRun}
        onStarted={vi.fn()}
        now={now}
      />,
    )
    expect(screen.queryByRole('img', { name: 'The drawing' })).toBeNull()
    expect(screen.getByRole('button', { name: /^Draw it/ })).toHaveProperty('disabled', true)
    await userEvent.click(screen.getByRole('button', { name: /A harbour/ }))
    expect(onPick).toHaveBeenCalledWith('a')
    await userEvent.click(screen.getByRole('button', { name: 'Drawing 1, landed' }))
    expect(onRun).toHaveBeenCalledWith('s1')
  })

  it('turns the chosen picture into a drawing and opens it (IA, Make: SVG)', async () => {
    const onRun = vi.fn()
    const picture = new Blob(['png'])
    const draw = vi.fn(async () => ok({ svg: drawing('s2', { status: 'pending' }) }))
    const onStarted = vi.fn(async () => {})
    render(
      <SvgMode
        {...moves}
        drawings={[drawing('s1')]}
        images={[image('a', { prompt: 'A harbour' })]}
        chosenId="a"
        runId="s1"
        api={api({ draw })}
        onRun={onRun}
        onStarted={onStarted}
        now={now}
        load={async () => picture}
      />,
    )
    expect(screen.getByRole('img', { name: 'The drawing' }).getAttribute('src')).toBe(
      '/api/v1/playground/svgs/s1/drawing',
    )
    await userEvent.click(screen.getByRole('button', { name: /Draw “A harbour”/ }))
    expect(draw).toHaveBeenCalledWith(picture)
    expect(onStarted).toHaveBeenCalled()
    expect(onRun).toHaveBeenCalledWith('s2')
  })

  it('says the usual time of the model that drew last, and runs a failed drawing again', async () => {
    const runAgain = vi.fn(async () => ok(null))
    const onStarted = vi.fn(async () => {})
    render(
      <SvgMode
        {...moves}
        drawings={[drawing('s1', { status: 'failed', drawingPath: null, error: 'x' })]}
        images={[image('a')]}
        chosenId="a"
        runId="s1"
        api={api({ runAgain })}
        pace={{ waiting: 0, secondsByModel: { [drawing('s1').modelId]: 130 } }}
        onStarted={onStarted}
        now={now}
      />,
    )
    expect(screen.getByRole('button', { name: /free · about 2 min$/ })).toBeTruthy()
    await userEvent.click(screen.getByRole('button', { name: 'Run again' }))
    expect(runAgain).toHaveBeenCalledWith('s1')
    expect(onStarted).toHaveBeenCalledOnce()
  })

  it('says a refusal under the pill', async () => {
    const draw = vi.fn(async () => ({
      ok: false as const,
      status: 503,
      error: { error: 'no SVG model is enabled', code: 'refused' as const },
    }))
    render(
      <SvgMode
        {...moves}
        drawings={[]}
        images={[image('a')]}
        chosenId="a"
        runId={undefined}
        api={api({ draw })}
        onStarted={vi.fn()}
        now={now}
        load={async () => new Blob(['png'])}
      />,
    )
    await userEvent.click(screen.getByRole('button', { name: /Draw/ }))
    expect(screen.getByText('no SVG model is enabled')).toBeTruthy()
  })
})

describe('Sound and Music', () => {
  const sound = (overrides: Partial<SfxJobRecord> = {}): SfxJobRecord => ({
    id: 'snd',
    game: '__prototype__',
    prompt: 'a coin landing',
    duration: 2,
    status: 'done',
    assetKey: '__prototype__/sfx/snd/v1.mp3',
    audioUrl: null,
    error: null,
    createdAt: '2026-12-12T11:00:00Z',
    updatedAt: '2026-12-12T11:00:00Z',
    createdBy: 'u',
    model: null,
    seed: null,
    loop: null,
    version: 1,
    ...overrides,
  })

  const song = (overrides: Partial<Song> = {}): Song => ({
    id: 'song',
    prompt: 'calm harbour',
    status: 'pending',
    audioUrl: null,
    assetKey: null,
    error: null,
    createdAt: '2026-12-12T11:00:00Z',
    model: null,
    seed: null,
    settings: null,
    plan: null,
    version: null,
    title: 'Calm Harbour',
    take: null,
    coverPath: null,
    coverWaiting: false,
    ...overrides,
  })

  it('plays kept files through the module that stored them', () => {
    expect(audioPathOf('sfx', 'p/sfx/a/v1.mp3')).toBe('/api/v1/sfx/assets/p/sfx/a/v1.mp3')
    expect(soundPathOf(sound())).toBe('/api/v1/sfx/assets/__prototype__/sfx/snd/v1.mp3')
    expect(soundPathOf(sound({ assetKey: null }))).toBeNull()
    expect(songPathOf(song())).toBeNull()
  })

  it('makes a sound of the chosen length and lists the takes with Play (IA, Make: Sound)', async () => {
    const makeSound = vi.fn(async () => ok({ id: 'n', status: 'done' }))
    render(<SoundMode sounds={[sound()]} api={{ makeSound }} onStarted={vi.fn()} now={now} />)
    expect(screen.getByRole('button', { name: /Play a coin landing/ })).toBeTruthy()
    const seconds = screen.getByRole('spinbutton', { name: 'Seconds' })
    await userEvent.clear(seconds)
    await userEvent.type(seconds, '5')
    await userEvent.type(screen.getByLabelText('Prompt'), 'rain on a tent')
    await userEvent.click(screen.getByRole('button', { name: /Make a sound/ }))
    expect(makeSound).toHaveBeenCalledWith('rain on a tent', 5)
  })

  it('asks a running song for news every 5 s and keeps a landed one once (IA, Make: Music)', async () => {
    vi.useFakeTimers()
    const calls = {
      pollSong: vi.fn(async () => ok({ status: 'processing' })),
      keepSong: vi.fn(async () => ok({ assetKey: 'k' })),
    }
    const onNews = vi.fn(async () => {})
    const { rerender } = renderHook(({ songs }) => useSongNews(songs, calls, onNews), {
      initialProps: { songs: [song()] },
    })
    await act(async () => vi.advanceTimersByTime(SONG_POLL_MS))
    expect(calls.pollSong).toHaveBeenCalledWith('song')
    rerender({ songs: [song({ status: 'done', audioUrl: 'https://cdn/x.mp3' })] })
    rerender({ songs: [song({ status: 'done', audioUrl: 'https://cdn/x.mp3' })] })
    await act(async () => {})
    expect(calls.keepSong).toHaveBeenCalledTimes(1)
  })
})
