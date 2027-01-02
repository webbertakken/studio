// Rules: information-architecture.md (Make; States).
import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { useState } from 'react'
import { describe, expect, it, vi } from 'vitest'
import { failuresOf, Needs, needsOf } from '../../../client/screens/MakeStart'
import type { Pace } from '../../../shared/types/pace'
import type { PlaygroundImage } from '../../../shared/types/playground'
import { pictureParameters } from '../../../test/pictureParameters'
import { renderInRouter } from '../../../test/renderInRouter'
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
  startedAt: null,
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

  it('focuses the chosen version, and nothing while none is chosen', () => {
    const works = worksOf(thread)
    expect(workInFocus(works, 'c')?.rootId).toBe('c')
    expect(workInFocus(works, undefined)).toBeUndefined()
    expect(workInFocus(works, 'gone')).toBeUndefined()
    expect(versionInFocus(works[0]!)?.id).toBe('d')
    expect(versionInFocus(works[0]!, 'b')?.id).toBe('b')
  })

  it('knows when a run is still going, so the page reads again', () => {
    expect(isRunning(thread)).toBe(false)
    expect(isRunning([image('x', { status: 'pending' })])).toBe(true)
  })
})

describe('Needs you', () => {
  const INK =
    'A loose ink drawing with grey watercolour wash on a cream sketchbook page: seven small groups of game objects, one per game family, sketched in seven small vignettes. No people, no hands.'
  const DOWN =
    'Replicate failed: Prediction failed: Async prediction failed: ModelError: Service is temporarily unavailable. Please try again later. (E004) (1cah9wlWR9)'
  const failed = (id: string, overrides: Partial<PlaygroundImage> = {}) =>
    image(id, { status: 'failed', error: DOWN, prompt: INK, picturePath: null, ...overrides })
  const again = {
    askAgain: vi.fn(async () => ({ ok: true as const, value: { image: image('f') } })),
    runAgain: vi.fn<PlaygroundApi['runAgain']>(async () => ({ ok: true, value: undefined })),
  }
  const onChanged = vi.fn(async () => undefined)
  const show = (images: ReadonlyArray<PlaygroundImage>, runs = {}) =>
    renderInRouter(
      <Needs
        failures={failuresOf({ images, ...runs }, again, now)}
        needs={[]}
        onChanged={onChanged}
      />,
    )

  it('says a failure in a short name and a few words, never the prompt or the error', async () => {
    await show([failed('f')])
    const row = screen.getByRole('listitem')
    expect(row.textContent).toMatch(/^A loose ink drawing.*…Failed: the service was downRun again$/)
    expect(row.textContent?.length).toBeLessThan(110)
    expect(screen.getByRole('link', { name: /^A loose ink/ }).getAttribute('href')).toBe('/?v=f')
  })

  it('holds more failures behind one row, which opens them', async () => {
    await show([failed('f'), failed('g')])
    expect(screen.getByRole('listitem').textContent).toBe(
      '2 pictures failedFailed: the service was downSee them',
    )
    await userEvent.click(screen.getByRole('button', { name: 'See them' }))
    expect(screen.getAllByRole('button', { name: 'Run again' })).toHaveLength(2)
    await userEvent.click(screen.getByRole('button', { name: 'Hide them' }))
    expect(screen.queryByRole('link')).toBeNull()
  })

  it('gives no reason for all when they differ', async () => {
    await show([failed('f'), failed('g', { error: 'out of memory' })])
    expect(screen.getByRole('listitem').textContent).toBe('2 pictures failedSee them')
  })

  it('runs a failure again from its row, and says there why it could not', async () => {
    again.runAgain.mockResolvedValueOnce({
      ok: false,
      status: 404,
      error: { error: 'Job not found', code: 'refused' },
    })
    await show([failed('f')])
    await userEvent.click(screen.getByRole('button', { name: 'Run again' }))
    expect(screen.getByRole('alert').textContent).toBe('This run is gone. Make it anew.')
    expect(onChanged).not.toHaveBeenCalled()
    await userEvent.click(screen.getByRole('button', { name: 'Run again' }))
    expect(again.runAgain).toHaveBeenLastCalledWith('f')
    expect(onChanged).toHaveBeenCalledOnce()
    expect(screen.queryByRole('alert')).toBeNull()
  })

  it("says the price of a provider's picture, and only opens a provider's edit", async () => {
    const hosted = { route: 'hosted', modelId: 'flux-3', role: 'change' } as const
    await show([
      failed('p', { ...hosted, origin: 'iterate', prompt: 'A pier' }),
      failed('e', { ...hosted, origin: 'edit', prompt: 'An edit' }),
    ])
    await userEvent.click(screen.getByRole('button', { name: 'See them' }))
    await userEvent.click(screen.getByRole('button', { name: /^Run again US\$/ }))
    expect(again.askAgain).toHaveBeenCalledWith('p')
    expect(screen.getByRole('link', { name: 'Open' }).getAttribute('href')).toBe('/?v=e')
  })

  it('asks for the newest drawing and the newest 3D model that failed', async () => {
    const run = { status: 'failed', error: 'out of memory', createdAt: '2026-12-12T09:00:00Z' }
    await show([], { drawing: { ...run, id: 's1' }, mesh: { ...run, id: 'm1' } })
    expect(screen.getByRole('listitem').textContent).toMatch(/^2 runs failed/)
    await userEvent.click(screen.getByRole('button', { name: 'See them' }))
    expect(screen.getByRole('link', { name: 'Drawing' }).getAttribute('href')).toBe(
      '/?mode=svg&run=s1',
    )
    expect(screen.getByRole('link', { name: '3D model' }).getAttribute('href')).toBe(
      '/?mode=3d&run=m1',
    )
  })

  it('leaves out what was cancelled, tried again since, or failed days ago', () => {
    expect(
      failuresOf(
        {
          images: [
            failed('cancelled', { error: 'Cancelled by user' }),
            failed('replaced', { createdAt: '2026-12-12T09:00:00Z' }),
            image('later', { parentId: 'replaced', createdAt: '2026-12-12T09:05:00Z' }),
            failed('old', { createdAt: '2026-12-08T09:00:00Z' }),
          ],
        },
        again,
        now,
      ),
    ).toEqual([])
  })

  it('lists reviews first, then approvals, then providers near their cap', () => {
    const needs = needsOf(
      {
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
        toReview: 6,
      },
      true,
    )
    expect(needs.map((need) => need.id)).toEqual(['review', 'joins', 'logins', 'cap-bfl'])
    expect(needs[0]?.title).toBe('6 pieces wait for review')
  })

  it('keeps machine approvals for the owner', () => {
    const needs = needsOf(
      { joins: [{ id: 'j' } as never], logins: [], providers: [], toReview: 0 },
      false,
    )
    expect(needs).toEqual([])
  })
})

describe('Make', () => {
  const onChanged = vi.fn(async () => undefined)
  const api = (): PlaygroundApi => ({
    generate: vi.fn(async () => ({ ok: true as const, value: { image: image('n') } })),
    iterate: vi.fn(async () => ({ ok: true as const, value: { image: image('n') } })),
    upload: vi.fn(),
    edit: vi.fn(),
    composite: vi.fn(),
    create3d: vi.fn(),
    draw: vi.fn(),
    askAgain: vi.fn(),
    runAgain: vi.fn(),
  })
  const defaults = { generate: 'z-image-turbo', change: 'qwen-image-edit-2511', remove: null }

  it('continues the work in focus with its next version, free on the team’s machines', async () => {
    const calls = api()
    const onStarted = vi.fn(async () => undefined)
    render(
      <Make
        images={thread}
        chosenId="d"
        defaults={defaults}
        api={calls}
        onPick={vi.fn()}
        onNew={vi.fn()}
        onChanged={onChanged}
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

  it('starts a new picture while nothing is chosen, whatever the thread holds', async () => {
    const calls = api()
    render(
      <Make
        images={thread}
        chosenId={undefined}
        defaults={defaults}
        api={calls}
        onPick={vi.fn()}
        onNew={vi.fn()}
        onChanged={onChanged}
        onStarted={vi.fn(async () => undefined)}
        now={now}
      />,
    )
    expect(screen.queryByRole('heading')).toBeNull()
    expect(screen.queryByRole('list', { name: 'Versions' })).toBeNull()
    await userEvent.type(screen.getByLabelText('Prompt'), 'A lighthouse')
    await userEvent.click(screen.getByRole('button', { name: /Make a picture/ }))
    expect(calls.generate).toHaveBeenCalledWith('A lighthouse', {})
    expect(calls.iterate).not.toHaveBeenCalled()
  })

  it('leaves the open work for a new picture with the words and the focus kept', async () => {
    const calls = api()
    const Opened = () => {
      const [chosenId, setChosenId] = useState<string | undefined>('d')
      return (
        <Make
          images={thread}
          chosenId={chosenId}
          defaults={defaults}
          api={calls}
          onPick={setChosenId}
          onNew={() => setChosenId(undefined)}
          onChanged={onChanged}
          onStarted={vi.fn(async () => undefined)}
          now={now}
        />
      )
    }
    render(<Opened />)
    await userEvent.type(screen.getByLabelText('Prompt'), 'A lighthouse')
    await userEvent.click(screen.getByRole('button', { name: 'New picture' }))
    const prompt = screen.getByLabelText<HTMLTextAreaElement>('Prompt')
    expect(prompt.value).toBe('A lighthouse')
    expect(document.activeElement).toBe(prompt)
    await userEvent.click(screen.getByRole('button', { name: /Make a picture/ }))
    expect(calls.generate).toHaveBeenCalledWith('A lighthouse', {})
  })

  const stage = (shown: PlaygroundImage, calls: PlaygroundApi, pace?: Pace) =>
    render(
      <Make
        images={[shown]}
        chosenId={shown.id}
        defaults={defaults}
        api={calls}
        onPick={vi.fn()}
        onNew={vi.fn()}
        onChanged={onChanged}
        onStarted={vi.fn()}
        {...(pace ? { pace } : {})}
        now={now}
      />,
    )
  const pace = {
    waiting: 7,
    secondsByModel: { 'z-image-turbo-q4_k_m.gguf': 22, 'qwen-image-edit-2511': 91 },
  }
  const pending = (overrides: Partial<PlaygroundImage>) =>
    image('p', { status: 'pending', picturePath: null, ...overrides })

  it('finds the words again after the maker was elsewhere', async () => {
    const first = stage(image('a'), api())
    await userEvent.type(screen.getByLabelText('Prompt'), 'A lighthouse')
    first.unmount()
    stage(image('a'), api())
    expect(screen.getByLabelText<HTMLTextAreaElement>('Prompt').value).toBe('A lighthouse')
  })

  it('says the usual time beside the price', () => {
    stage(image('a'), api(), pace)
    expect(screen.getByRole('button', { name: 'Make version 2 free · about 90 s' })).toBeDefined()
  })

  it('says how many runs wait while one waits for a machine', () => {
    stage(pending({}), api(), pace)
    expect(screen.getByRole('status').textContent).toBe('Waiting for a machine')
    expect(screen.getByText('7 runs wait.')).toBeDefined()
  })

  it('says how long a machine has had a run, and how long it usually takes', () => {
    stage(pending({ startedAt: '2026-12-12T11:57:00Z' }), api(), pace)
    expect(screen.getByRole('status').textContent).toBe('On a machine')
    expect(screen.getByText('For 3 min, usually about 20 s.')).toBeDefined()
  })

  it('speaks of no machine for a provider, nor for an edit being put in its picture', () => {
    const { unmount } = stage(pending({ route: 'hosted' }), api(), pace)
    expect(screen.getByRole('status').textContent).toBe('Making it')
    unmount()
    stage(pending({ status: 'landed' }), api(), pace)
    expect(screen.getByRole('status').textContent).toBe('Making it')
  })

  it('runs a failed version again from its stage', async () => {
    const calls = { ...api(), runAgain: vi.fn(async () => ({ ok: true as const, value: null })) }
    onChanged.mockClear()
    stage(image('f', { status: 'failed', error: 'x', picturePath: null }), calls)
    await userEvent.click(screen.getByRole('button', { name: 'Run again' }))
    expect(calls.runAgain).toHaveBeenCalledWith('f')
    expect(onChanged).toHaveBeenCalledOnce()
  })

  it('is called by the first clause of its words, with the whole prompt folded', () => {
    const prompt = 'A harbour: boats, nets and gulls, in a thin morning fog'
    render(
      <Make
        images={[image('a', { prompt })]}
        chosenId="a"
        defaults={defaults}
        api={api()}
        onPick={vi.fn()}
        onNew={vi.fn()}
        onChanged={onChanged}
        onStarted={vi.fn()}
        now={now}
      />,
    )
    expect(screen.getByRole('heading', { name: 'A harbour' })).toBeDefined()
    expect(screen.getByText(prompt).closest('details')?.open).toBe(false)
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
        onNew={vi.fn()}
        onChanged={onChanged}
        onStarted={vi.fn()}
        now={now}
      />,
    )
    await userEvent.type(screen.getByLabelText('Prompt'), 'A lighthouse')
    await userEvent.click(screen.getByRole('button', { name: /Make a picture/ }))
    expect(screen.getByText('No machine can run this now')).toBeDefined()
    expect(screen.getByLabelText<HTMLTextAreaElement>('Prompt').value).toBe('A lighthouse')
  })

  it('names a failed version’s reason on the stage, and keeps the machine’s own words folded', () => {
    render(
      <Make
        images={[image('f', { status: 'failed', error: 'Out of memory', picturePath: null })]}
        chosenId="f"
        defaults={defaults}
        api={api()}
        onPick={vi.fn()}
        onNew={vi.fn()}
        onChanged={onChanged}
        onStarted={vi.fn()}
        now={now}
      />,
    )
    expect(screen.getByText('Failed: the machine ran out of memory')).toBeDefined()
    expect(screen.getByText('Out of memory').closest('details')?.open).toBe(false)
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
    askAgain: vi.fn(),
    runAgain: vi.fn(),
  })
  const defaults = { generate: 'z-image-turbo', change: 'flux-3', remove: null }
  const parametersWith = (overrides = {}) => ({
    byModel: { 'z-image-turbo-q4_k_m.gguf': pictureParameters(overrides) },
    setDefault: vi.fn(async () => null),
  })

  const renderMake = (
    over: {
      images?: PlaygroundImage[]
      chosenId?: string
      parameters?: ReturnType<typeof parametersWith>
    } = {},
  ) => {
    const calls = api()
    const parameters = over.parameters ?? parametersWith()
    render(
      <Make
        images={over.images ?? []}
        chosenId={over.chosenId}
        defaults={defaults}
        api={calls}
        parameters={parameters}
        onPick={vi.fn()}
        onNew={vi.fn()}
        onChanged={vi.fn()}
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
    await userEvent.click(
      screen.getByRole('button', { name: 'Make default for you: 20 for Steps' }),
    )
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
    renderMake({ images: thread, chosenId: 'd' })
    expect(screen.queryByRole('button', { name: /^Options/ })).toBeNull()
  })
})
