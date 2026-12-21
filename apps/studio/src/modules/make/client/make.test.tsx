// Rules: information-architecture.md (Home, Make, Library; States).
import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { describe, expect, it, vi } from 'vitest'
import { needsOf } from '../../../client/screens/Home'
import type { PlaygroundImage } from '../../../shared/types/playground'
import type { GlobalJobView } from '../../../shared/types/worker'
import { pictureParameters } from '../../../test/pictureParameters'
import { libraryItemsOf } from './Library'
import { Make } from './Make'
import type { PlaygroundApi } from './playgroundApi'
import { isRunning, titleOf, versionInFocus, workInFocus, worksOf } from './thread'

const now = new Date('2026-12-12T12:00:00Z')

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
  width: 1184,
  height: 880,
  estimateMicroUsd: 0,
  shape: null,
  createdAt: `2026-12-12T10:0${id.length}:00Z`,
  ...overrides,
})

const thread = [
  image('a', { createdAt: '2026-12-12T09:00:00Z', prompt: 'A harbour' }),
  image('b', {
    createdAt: '2026-12-12T09:10:00Z',
    parentId: 'a',
    origin: 'iterate',
    prompt: 'fog',
  }),
  image('c', { createdAt: '2026-12-12T09:20:00Z', prompt: 'A fox' }),
  image('d', {
    createdAt: '2026-12-12T09:30:00Z',
    parentId: 'b',
    origin: 'iterate',
    prompt: 'dusk',
  }),
]

describe('thread', () => {
  it('groups pictures into works by what they were made from, newest work first', () => {
    const works = worksOf(thread)
    expect(works.map((work) => work.rootId)).toEqual(['a', 'c'])
    expect(works[0]?.versions.map((each) => each.id)).toEqual(['a', 'b', 'd'])
    expect(titleOf(works[0]!)).toBe('A harbour')
  })

  it('focuses the chosen version, else the newest', () => {
    const works = worksOf(thread)
    expect(workInFocus(works, 'c')?.rootId).toBe('c')
    expect(versionInFocus(works[0]!)?.id).toBe('d')
    expect(versionInFocus(works[0]!, 'b')?.id).toBe('b')
  })

  it('knows when a run is still going, so the page reads again', () => {
    expect(isRunning(thread)).toBe(false)
    expect(isRunning([image('x', { status: 'pending' })])).toBe(true)
  })
})

describe('Home needs', () => {
  it('lists my failed runs first, then approvals, then providers near their cap', () => {
    const needs = needsOf(
      {
        images: [image('f', { status: 'failed', error: 'Out of memory', prompt: 'A cat' })],
        joins: [{ id: 'j' } as never],
        logins: [{ userCode: 'AAAA' } as never],
        providers: [
          {
            provider: 'bfl',
            label: 'Black Forest Labs',
            configured: true,
            capCents: 1000,
            spentMicroUsd: 10_500_000,
          } as never,
        ],
      },
      true,
    )
    expect(needs.map((need) => need.id)).toEqual(['failed-f', 'joins', 'logins', 'cap-bfl'])
    expect(needs[0]?.words).toBe('Your picture “A cat” failed: Out of memory')
  })

  it('keeps machine approvals for the owner', () => {
    const needs = needsOf(
      { images: [], joins: [{ id: 'j' } as never], logins: [], providers: [] },
      false,
    )
    expect(needs).toEqual([])
  })
})

describe('Library', () => {
  const job = (id: string, overrides: Partial<GlobalJobView>): GlobalJobView => ({
    id,
    gameId: 'adhoc',
    kind: 'image',
    model: null,
    vramGbEstimate: 0,
    status: 'done',
    attempts: 1,
    claimedBy: null,
    claimedAt: null,
    startedAt: null,
    completedAt: null,
    updatedAt: null,
    lastError: null,
    prompt: 'A fox',
    progress: null,
    resultPath: `/x/${id}`,
    resolvedAt: null,
    resolvedBy: null,
    resolution: null,
    ...overrides,
  })

  it('holds finished work with a readable file, found by words and kind', () => {
    const jobs = [
      job('a', {}),
      job('b', { resultPath: null }),
      job('c', { kind: 'sound', prompt: 'A bell' }),
      job('d', { kind: 'edit', prompt: 'A red fox' }),
    ]
    expect(libraryItemsOf(jobs, 'all', '').map((each) => each.id)).toEqual(['a', 'c', 'd'])
    expect(libraryItemsOf(jobs, 'image', '').map((each) => each.id)).toEqual(['a', 'd'])
    expect(libraryItemsOf(jobs, 'all', 'bell').map((each) => each.id)).toEqual(['c'])
  })
})

describe('Make', () => {
  const api = (): PlaygroundApi => ({
    generate: vi.fn(async () => ({ ok: true as const, value: { image: image('n') } })),
    iterate: vi.fn(async () => ({ ok: true as const, value: { image: image('n') } })),
    upload: vi.fn(),
    edit: vi.fn(),
    composite: vi.fn(),
    create3d: vi.fn(),
    draw: vi.fn(),
  })
  const defaults = { generate: 'z-image-turbo', change: 'qwen-image-edit-2511', remove: null }

  it('continues the work in focus with its next version, free on the team’s machines', async () => {
    const calls = api()
    const onStarted = vi.fn(async () => undefined)
    render(
      <Make
        images={thread}
        chosenId={undefined}
        defaults={defaults}
        api={calls}
        onPick={vi.fn()}
        onStarted={onStarted}
        now={now}
      />,
    )
    expect(screen.getByRole('heading', { name: 'A harbour' })).toBeDefined()
    expect(screen.getByText(/Version 3 of 3/)).toBeDefined()
    await userEvent.type(screen.getByLabelText('Prompt'), 'more fog')
    await userEvent.click(screen.getByRole('button', { name: /Make version 4 free/ }))
    expect(calls.iterate).toHaveBeenCalledWith('d', 'more fog', {})
    expect(onStarted).toHaveBeenCalled()
    expect(screen.getByLabelText<HTMLTextAreaElement>('Prompt').value).toBe('')
  })

  it('says a refusal in the composer and keeps the words', async () => {
    const calls = {
      ...api(),
      generate: vi.fn(async () => ({
        ok: false as const,
        status: 409,
        error: { error: 'No machine can run this now', code: 'refused' as const },
      })),
    }
    render(
      <Make
        images={[]}
        chosenId={undefined}
        defaults={defaults}
        api={calls}
        onPick={vi.fn()}
        onStarted={vi.fn()}
        now={now}
      />,
    )
    expect(screen.getByText('Make your first picture.')).toBeDefined()
    await userEvent.type(screen.getByLabelText('Prompt'), 'A lighthouse')
    await userEvent.click(screen.getByRole('button', { name: /Make a picture/ }))
    expect(screen.getByText('No machine can run this now')).toBeDefined()
    expect(screen.getByLabelText<HTMLTextAreaElement>('Prompt').value).toBe('A lighthouse')
  })

  it('names a failed version’s reason on the stage', () => {
    render(
      <Make
        images={[image('f', { status: 'failed', error: 'Out of memory', picturePath: null })]}
        chosenId={undefined}
        defaults={defaults}
        api={api()}
        onPick={vi.fn()}
        onStarted={vi.fn()}
        now={now}
      />,
    )
    expect(screen.getByText('Out of memory')).toBeDefined()
  })
})

describe('Make: picture options', () => {
  const api = (): PlaygroundApi => ({
    generate: vi.fn(async () => ({ ok: true as const, value: { image: image('n') } })),
    iterate: vi.fn(async () => ({ ok: true as const, value: { image: image('n') } })),
    upload: vi.fn(),
    edit: vi.fn(),
    composite: vi.fn(),
    create3d: vi.fn(),
    draw: vi.fn(),
  })
  const defaults = { generate: 'z-image-turbo', change: 'flux-3', remove: null }
  const parametersWith = (overrides = {}) => ({
    byModel: { 'z-image-turbo-q4_k_m.gguf': pictureParameters(overrides) },
    setDefault: vi.fn(async () => null),
  })

  const renderMake = (
    over: { images?: PlaygroundImage[]; parameters?: ReturnType<typeof parametersWith> } = {},
  ) => {
    const calls = api()
    const parameters = over.parameters ?? parametersWith()
    render(
      <Make
        images={over.images ?? []}
        chosenId={undefined}
        defaults={defaults}
        api={calls}
        parameters={parameters}
        onPick={vi.fn()}
        onStarted={vi.fn(async () => undefined)}
        now={now}
      />,
    )
    return { calls, parameters }
  }

  it("keeps the model's parameters behind Options, basic ones up front and the rest behind Model settings", async () => {
    renderMake()
    expect(screen.queryByLabelText('Steps')).toBeNull()
    const options = screen.getByRole('button', { name: 'Options' })
    expect(options.getAttribute('aria-expanded')).toBe('false')
    await userEvent.click(options)
    expect(options.getAttribute('aria-expanded')).toBe('true')
    expect(screen.getByLabelText('Steps')).toBeDefined()
    expect(screen.getByLabelText('Guidance')).toBeDefined()
    const settings = screen.getByText('Model settings').closest('details')
    expect(settings?.open).toBe(false)
    expect(settings?.contains(screen.getByLabelText('Sampler'))).toBe(true)
  })

  it('makes a picture with the values typed, and counts them on Options', async () => {
    const { calls } = renderMake()
    await userEvent.click(screen.getByRole('button', { name: 'Options' }))
    await userEvent.type(screen.getByLabelText('Steps'), '20')
    expect(screen.getByRole('button', { name: 'Options · 1' })).toBeDefined()
    await userEvent.type(screen.getByLabelText('Prompt'), 'A lighthouse')
    await userEvent.click(screen.getByRole('button', { name: /Make a picture/ }))
    expect(calls.generate).toHaveBeenCalledWith('A lighthouse', { steps: 20 })
  })

  it('lets the field refuse a value out of its range, and asks nothing', async () => {
    const { calls } = renderMake()
    await userEvent.click(screen.getByRole('button', { name: 'Options' }))
    await userEvent.type(screen.getByLabelText('Steps'), '500')
    await userEvent.type(screen.getByLabelText('Prompt'), 'A lighthouse')
    await userEvent.click(screen.getByRole('button', { name: /Make a picture/ }))
    expect(screen.getByLabelText<HTMLInputElement>('Steps').validity.rangeOverflow).toBe(true)
    expect(calls.generate).not.toHaveBeenCalled()
  })

  it("keeps a typed value as the member's own default, and sends the options back to their defaults", async () => {
    const { parameters } = renderMake()
    await userEvent.click(screen.getByRole('button', { name: 'Options' }))
    await userEvent.type(screen.getByLabelText('Steps'), '20')
    await userEvent.click(screen.getByRole('button', { name: 'Make 20 your default for Steps' }))
    expect(parameters.setDefault).toHaveBeenCalledWith(
      'z-image-turbo-q4_k_m.gguf',
      'steps',
      20,
      'mine',
    )
    await userEvent.click(screen.getByRole('button', { name: 'Back to the defaults' }))
    expect(screen.getByLabelText<HTMLInputElement>('Steps').value).toBe('')
    expect(screen.getByRole('button', { name: 'Options' })).toBeDefined()
  })

  it('offers no Options for a model that takes no parameters, such as a hosted one', () => {
    renderMake({ images: thread })
    expect(screen.queryByRole('button', { name: /^Options/ })).toBeNull()
  })
})
