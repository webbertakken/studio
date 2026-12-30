import { cleanup, render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { installTelemetrySink, type TelemetrySinkHandle } from '../../../../test/telemetrySink'
import type { MeshViewerProps } from './MeshViewer'
import { modelViewerFrom } from './ModelViewer'

const MODEL = { modelPath: '/models/key.glb', loadModel: async () => new ArrayBuffer(0) }

const Drawn = ({ label }: MeshViewerProps) => <div role="application" aria-label={label} />

const NoWebGl = () => {
  throw new Error('This browser cannot draw in 3D: WebGL is off or missing.')
}

let sink: TelemetrySinkHandle

beforeEach(() => {
  sink = installTelemetrySink()
  // React names every error a boundary caught on the console as well.
  vi.spyOn(console, 'error').mockImplementation(() => {})
})

afterEach(() => {
  cleanup()
  sink.uninstall()
  vi.restoreAllMocks()
})

const show = (load: Parameters<typeof modelViewerFrom>[0], reload = vi.fn()) => {
  const ModelViewer = modelViewerFrom(load, reload)
  render(
    <>
      <h1>Library</h1>
      <ModelViewer {...MODEL} label="A brass key" />
    </>,
  )
  return { reload }
}

describe('the viewer of a 3D model', () => {
  it('shows the model once the viewer is read', async () => {
    show(async () => ({ default: Drawn }))

    expect(screen.getByRole('status').textContent).toBe('Loading the viewer')
    expect(await screen.findByRole('application', { name: 'A brass key' })).toBeTruthy()
    expect(screen.queryByRole('status')).toBeNull()
  })

  it('says that it could not be read and offers to open the page again, in a page that stays', async () => {
    const { reload } = show(() =>
      Promise.reject(new TypeError('Failed to fetch dynamically imported module')),
    )

    const again = await screen.findByRole('button', { name: 'Reload the page' })
    expect(screen.getByRole('status').textContent).toContain('The viewer did not load')
    expect(screen.getByRole('heading', { name: 'Library' })).toBeTruthy()
    expect(reload).not.toHaveBeenCalled()

    await userEvent.click(again)
    expect(reload).toHaveBeenCalledOnce()
    sink.expectTelemetry({ channel: 'degraded', scope: 'playground' })
  })

  it('says why where the browser draws no 3D, and offers no reload that would not help', async () => {
    show(async () => ({ default: NoWebGl }))

    expect(
      await screen.findByText('This browser cannot draw in 3D: WebGL is off or missing.'),
    ).toBeTruthy()
    expect(screen.getByRole('status').textContent).toContain('The model could not be shown')
    expect(screen.getByRole('heading', { name: 'Library' })).toBeTruthy()
    expect(screen.queryByRole('button', { name: 'Reload the page' })).toBeNull()
    sink.expectTelemetry({ channel: 'degraded', scope: 'playground' })
  })
})
