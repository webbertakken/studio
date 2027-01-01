// Rules: information-architecture.md (Make: 3D, the Create workflow).
import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { Pace } from '../../../shared/types/pace'
import type {
  PlaygroundImage,
  PlaygroundMesh,
  PlaygroundMeshModel,
} from '../../../shared/types/playground'
import { CHAIN_PARAMETERS } from '../../../test/chainParameters'
import { loadMeshParameters } from './create3d/meshParameters'
import { CreateMode } from './CreateMode'
import type { PictureParameters } from './pictureOptions'
import type { MeshViewerProps } from './viewer/MeshViewer'

vi.mock('@tanstack/react-router', () => ({
  Link: ({ to, children }: { to: string; children: React.ReactNode }) => (
    <a href={to}>{children}</a>
  ),
}))

const now = new Date('2026-12-21T12:00:00Z')
const ok = <Value,>(value: Value) => ({ ok: true as const, value })

const CHAIN: PlaygroundMeshModel = {
  id: 'trellis2-ultrashape',
  displayName: 'TRELLIS.2 + UltraShape',
}
const PIXAL: PlaygroundMeshModel = { id: 'pixal3d', displayName: 'Pixal3D' }

const image = (id: string, overrides: Partial<PlaygroundImage> = {}): PlaygroundImage => ({
  id,
  parentId: null,
  origin: 'generate',
  prompt: 'Ninki Nanka',
  role: 'generate',
  modelId: 'z-image-turbo',
  route: 'local',
  status: 'done',
  error: null,
  asset: `__prototype__/image/${id}`,
  picturePath: `/api/v1/playground/images/${id}/picture`,
  width: 1024,
  height: 1024,
  estimateMicroUsd: 0,
  shape: null,
  startedAt: null,
  createdAt: '2026-12-21T10:00:00Z',
  ...overrides,
})

const run = (id: string, overrides: Partial<PlaygroundMesh> = {}): PlaygroundMesh => ({
  id,
  modelId: CHAIN.id,
  status: 'done',
  error: null,
  picturePath: `/api/v1/playground/meshes/${id}/picture`,
  modelPath: `/api/v1/playground/meshes/${id}/model`,
  seed: 7,
  parameters: {},
  startedAt: null,
  progress: null,
  createdAt: '2026-12-21T11:50:00Z',
  settledAt: '2026-12-21T11:54:00Z',
  ...overrides,
})

const pending = (overrides: Partial<PlaygroundMesh> = {}) =>
  run('m1', { status: 'pending', modelPath: null, settledAt: null, ...overrides })

const Viewer = ({ modelPath, label }: MeshViewerProps) => (
  <div role="application" aria-label={label} data-model={modelPath} />
)

const setup = (
  props: {
    runs?: ReadonlyArray<PlaygroundMesh>
    models?: ReadonlyArray<PlaygroundMeshModel>
    images?: ReadonlyArray<PlaygroundImage>
    byModel?: PictureParameters['byModel']
    chosenId?: string | undefined
    runId?: string | undefined
  } = {},
) => {
  const moves = { onPick: vi.fn(), onRun: vi.fn(), onNew: vi.fn() }
  const create3d = vi.fn(async () => ok({ mesh: pending({ id: 'm9' }) }))
  const runAgain = vi.fn(async () => ok(null))
  const onStarted = vi.fn(async () => {})
  const setDefault = vi.fn(async () => null)
  const picture = new Blob(['png'])
  render(
    <CreateMode
      runs={props.runs ?? []}
      models={props.models ?? [PIXAL, CHAIN]}
      parameters={{ byModel: props.byModel ?? { [CHAIN.id]: CHAIN_PARAMETERS }, setDefault }}
      images={props.images ?? [image('a')]}
      chosenId={'chosenId' in props ? props.chosenId : 'a'}
      runId={'runId' in props ? props.runId : 'm1'}
      {...moves}
      api={{ create3d, runAgain }}
      pace={Pace.unknown}
      onStarted={onStarted}
      now={now}
      load={async () => picture}
      Viewer={Viewer}
    />,
  )
  return { create3d, runAgain, onStarted, setDefault, picture, ...moves }
}

afterEach(() => vi.restoreAllMocks())

const strip = () => screen.getByRole('list', { name: 'Stages' })
const createPill = () => screen.getByRole('button', { name: /^Create/u })

describe('CreateMode', () => {
  it('shows the workflow as a numbered strip of its stages, each saying its main setting', () => {
    setup()

    const chips = within(strip())
      .getAllByRole('button')
      .map((chip) => chip.textContent)

    expect(chips).toEqual(['Shape resolution 512', 'Refine steps 50', 'Texture triangles 40,000'])
  })

  it('chooses the chained model for the maker, and says the price and the wait on Create', () => {
    setup()

    expect(screen.getByRole('button', { name: CHAIN.displayName })).toBeDefined()
    expect(createPill().textContent).toBe('Create free · about 8 min')
  })

  it("creates from the chosen picture with the model's own settings when nothing is set", async () => {
    const { create3d, onStarted, picture, onRun } = setup()

    await userEvent.click(createPill())

    expect(screen.getByText('From “Ninki Nanka”')).toBeDefined()
    expect(create3d).toHaveBeenCalledWith(picture, CHAIN.id, {})
    expect(onStarted).toHaveBeenCalled()
    expect(onRun).toHaveBeenCalledWith('m9')
  })

  it("creates from a picture of the maker's own once one is picked", async () => {
    // jsdom keeps no bytes behind an object URL: the preview's address is the browser's to make.
    const previewed = vi.spyOn(URL, 'createObjectURL').mockReturnValue('blob:dragon')
    const released = vi.spyOn(URL, 'revokeObjectURL').mockReturnValue()
    const { create3d } = setup({ images: [] })
    const own = new File(['png'], 'dragon.png', { type: 'image/png' })
    expect(createPill()).toHaveProperty('disabled', true)
    expect(screen.getByText('Choose a picture to start.')).toBeDefined()

    await userEvent.upload(screen.getByLabelText('Start from a picture of your own'), own)
    expect(screen.getByText('From dragon.png')).toBeDefined()
    await userEvent.click(createPill())

    expect(previewed).toHaveBeenCalledWith(own)
    expect(create3d).toHaveBeenCalledWith(own, CHAIN.id, {})
    // The pick is used once: its preview is released, and the next run needs a picture again.
    expect(released).toHaveBeenCalledWith('blob:dragon')
    expect(screen.getByText('Choose a picture to start.')).toBeDefined()
  })

  it("discloses a stage's settings from its chip: the basic ones, then the rest behind More", async () => {
    setup()

    await userEvent.click(within(strip()).getByRole('button', { name: /Texture/u }))

    const panel = screen.getByRole('region', { name: 'Texture settings' })
    expect(within(panel).getByLabelText('Triangles')).toBeDefined()
    expect(within(panel).getByLabelText('Texture size')).toBeDefined()
    expect(within(panel).getByText('More settings')).toBeDefined()
    expect(within(strip()).getByRole('button', { name: /Texture/u })).toHaveProperty(
      'ariaExpanded',
      'true',
    )
  })

  it("sends what is set in a stage, and says it on the stage's chip", async () => {
    const { create3d } = setup()

    await userEvent.click(within(strip()).getByRole('button', { name: /Texture/u }))
    await userEvent.type(screen.getByLabelText('Triangles'), '120000')
    await userEvent.click(createPill())

    expect(within(strip()).getByRole('button', { name: /Texture/u }).textContent).toBe(
      'Texture triangles 120,000 +1',
    )
    expect(create3d).toHaveBeenCalledWith(expect.anything(), CHAIN.id, { triangles: 120000 })
  })

  it('switches Refine off on the strip: its chip says off, its settings close, the wait drops', async () => {
    const { create3d } = setup()
    const refineChip = () => within(strip()).getByRole('button', { name: /Refine/u })
    await userEvent.click(refineChip())
    await userEvent.type(screen.getByLabelText('Steps'), '20')

    await userEvent.click(screen.getByRole('switch', { name: 'Refine stage' }))

    expect(refineChip().textContent).toBe('Refine off')
    expect(refineChip()).toHaveProperty('disabled', true)
    expect(screen.queryByRole('region', { name: 'Refine settings' })).toBeNull()
    expect(createPill().textContent).toBe('Create free · about 4 min')
    await userEvent.click(createPill())
    expect(create3d).toHaveBeenCalledWith(expect.anything(), CHAIN.id, { refine: false })
  })

  it('refuses a value that does not fit before anything is asked, in the composer', async () => {
    const { create3d } = setup()

    await userEvent.click(within(strip()).getByRole('button', { name: /Texture/u }))
    await userEvent.type(screen.getByLabelText('Triangles'), '5')
    await userEvent.click(createPill())

    expect(screen.getByText(/Triangles.*leave it empty for the default/u)).toBeDefined()
    expect(create3d).not.toHaveBeenCalled()
  })

  it('says a refusal of the studio in the composer', async () => {
    const { create3d } = setup()
    create3d.mockResolvedValueOnce({
      ok: false as const,
      status: 400,
      error: {
        error: '"trellis2-ultrashape" is not an enabled 3D model',
        code: 'refused' as const,
      },
    } as never)

    await userEvent.click(createPill())

    expect(screen.getByText('"trellis2-ultrashape" is not an enabled 3D model')).toBeDefined()
  })

  it('shows no strip for a model that declares no stages, only Create', async () => {
    const { create3d } = setup({ models: [PIXAL], byModel: {} })

    expect(screen.queryByRole('list', { name: 'Stages' })).toBeNull()
    expect(createPill().textContent).toBe('Create free · a few minutes')
    await userEvent.click(createPill())
    expect(create3d).toHaveBeenCalledWith(expect.anything(), PIXAL.id, {})
  })

  it('lets the maker pick another model from the model chip', async () => {
    const { create3d } = setup()

    await userEvent.click(screen.getByRole('button', { name: CHAIN.displayName }))
    await userEvent.click(screen.getByRole('radio', { name: PIXAL.displayName }))
    await userEvent.click(createPill())

    expect(screen.queryByRole('list', { name: 'Stages' })).toBeNull()
    expect(create3d).toHaveBeenCalledWith(expect.anything(), PIXAL.id, {})
  })

  it('says a run waits for a machine until one takes it', () => {
    setup({ runs: [pending()] })

    expect(screen.getByText('Waiting for a machine')).toBeDefined()
  })

  it("shows each stage of a run on a machine as waiting, running or done, with the running one's time", () => {
    setup({
      runs: [
        pending({
          startedAt: '2026-12-21T11:55:00Z',
          progress: { stage: 'refine', step: 2, steps: 3, at: '2026-12-21T11:57:00Z' },
        }),
      ],
    })

    const stages = screen.getByRole('list', { name: 'Progress' })
    const said = within(stages)
      .getAllByRole('listitem')
      .map((item) => item.textContent)

    expect(said).toEqual(['Shapedone', 'Refinerunning, 3 min', 'Texturewaiting'])
    expect(screen.getByText('For 5 min.')).toBeDefined()
    expect(screen.getAllByRole('status').map((each) => each.textContent)).toEqual([
      'On a machine',
      'Refine',
    ])
  })

  it('leaves Refine out of the stages of a run made without it', () => {
    setup({
      runs: [
        pending({
          parameters: { refine: false },
          startedAt: '2026-12-21T11:55:00Z',
          progress: { stage: 'texture', step: 2, steps: 2, at: '2026-12-21T11:58:00Z' },
        }),
      ],
    })

    const stages = screen.getByRole('list', { name: 'Progress' })

    expect(
      within(stages)
        .getAllByRole('listitem')
        .map((item) => item.textContent),
    ).toEqual(['Shapedone', 'Texturerunning, 2 min'])
  })

  it('says why a run failed, in the stage, and runs it again', async () => {
    const { runAgain, onStarted } = setup({
      runs: [run('m1', { status: 'failed', modelPath: null, error: 'out of device memory' })],
    })

    expect(screen.getByText('Failed: the machine ran out of memory')).toBeDefined()
    expect(screen.getByText('out of device memory').closest('details')?.open).toBe(false)
    await userEvent.click(screen.getByRole('button', { name: 'Run again' }))
    expect(runAgain).toHaveBeenCalledWith('m1')
    expect(onStarted).toHaveBeenCalledOnce()
  })

  it('shows a landed model in the viewer, with Download and what it was made with', () => {
    setup({ runs: [run('m1', { parameters: { refine: false, triangles: 80000 } })] })

    const viewer = screen.getByRole('application', {
      name: '3D model made with TRELLIS.2 + UltraShape',
    })

    expect(viewer.dataset.model).toBe('/api/v1/playground/meshes/m1/model')
    expect(screen.getByRole('link', { name: 'Download' }).getAttribute('href')).toBe(
      '/api/v1/playground/meshes/m1/model',
    )
    expect(screen.getByText('10 min ago · made in 4 min · seed 7')).toBeDefined()
    expect(screen.getByText('Refine off · Triangles 80,000')).toBeDefined()
  })

  it("says a landed model was made with the model's own settings when none differ", () => {
    setup({ runs: [run('m1')] })

    expect(screen.getByText("The model's own settings")).toBeDefined()
  })

  it("fills the composer with a run's settings", async () => {
    const { create3d } = setup({
      runs: [run('m1', { parameters: { refine: false, triangles: 80000 } })],
    })

    await userEvent.click(screen.getByRole('button', { name: 'Use its settings' }))
    await userEvent.click(createPill())

    expect(create3d).toHaveBeenCalledWith(expect.anything(), CHAIN.id, {
      refine: false,
      triangles: 80000,
    })
  })

  it('lists the runs as the versions strip, and opens the one picked', async () => {
    const { onRun } = setup({
      runs: [run('m2'), run('m1', { status: 'failed', modelPath: null, error: 'no mesh' })],
    })

    expect(screen.getByText('no mesh')).toBeDefined()
    await userEvent.click(screen.getByRole('button', { name: 'Model 2, landed' }))

    expect(onRun).toHaveBeenCalledWith('m2')
  })

  it('opens no model by itself: a picture is chosen, and the models made before wait under it', async () => {
    const { onPick, onRun } = setup({ runs: [run('m1')], runId: undefined, chosenId: undefined })

    expect(screen.queryByRole('application')).toBeNull()
    expect(createPill()).toHaveProperty('disabled', true)
    await userEvent.click(screen.getByRole('button', { name: /^Ninki Nanka/u }))
    expect(onPick).toHaveBeenCalledWith('a')
    await userEvent.click(
      within(screen.getByRole('region', { name: 'Your 3D models' })).getByRole('button'),
    )
    expect(onRun).toHaveBeenCalledWith('m1')
  })

  it('makes an open model again from its own picture when no other is chosen', async () => {
    const { create3d } = setup({ runs: [run('m1')], chosenId: undefined })

    expect(screen.getByText('From the same picture')).toBeDefined()
    await userEvent.click(createPill())

    expect(create3d).toHaveBeenCalledWith(expect.anything(), CHAIN.id, {})
  })

  it('leaves an open model for a new one', async () => {
    const { onNew } = setup({ runs: [run('m1')] })

    await userEvent.click(screen.getByRole('button', { name: 'New model' }))

    expect(onNew).toHaveBeenCalled()
  })
})

describe('loadMeshParameters', () => {
  it("reads each mesh model's parameters once, leaving out a model without any or whose read fails", async () => {
    const load = vi.fn(async (modelId: string) =>
      modelId === CHAIN.id
        ? ok({ modelId, own: 'mine' as const, parameters: [...CHAIN_PARAMETERS] })
        : modelId === PIXAL.id
          ? ok({ modelId, own: 'mine' as const, parameters: [] })
          : {
              ok: false as const,
              status: 404,
              error: { error: `${modelId} is no model`, code: 'refused' as const },
            },
    )

    const byModel = await loadMeshParameters(
      [CHAIN, PIXAL, { id: 'gone', displayName: 'Gone' }],
      load,
    )

    expect(Object.keys(byModel)).toEqual([CHAIN.id])
    expect(load.mock.calls.map(([id]) => id)).toEqual([CHAIN.id, PIXAL.id, 'gone'])
  })
})
