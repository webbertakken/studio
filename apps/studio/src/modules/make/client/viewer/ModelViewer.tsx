// A 3D model wherever one is opened: the viewer is read when the first model is, since three.js is as large as the rest
// of the app. A viewer that cannot be read or cannot draw says so in its own frame, and the page around it stays
// (information-architecture.md, Make: 3D).
import { CatchBoundary } from '@tanstack/react-router'
import { type ComponentType, lazy, type ReactNode, Suspense } from 'react'
import { Pill, StateWord } from '../../../../design/controls'
import { messageOf } from '../../../../shared/kernel'
import { telemetry } from '../../../../shared/telemetry'
import type { MeshViewerProps } from './MeshViewer'

type LoadViewer = () => Promise<{ readonly default: ComponentType<MeshViewerProps> }>

/** The viewer's file did not come: the network dropped it, or a deploy took the files of the build this page is from. */
class ViewerNotLoaded extends Error {}

const Frame = ({ children, busy = false }: { children: ReactNode; busy?: boolean }) => (
  <div className="viewer">
    <div className="stage-art create-frame viewer-frame" aria-busy={busy}>
      <output className={busy ? 'viewer-note quiet' : 'viewer-note'}>{children}</output>
    </div>
  </div>
)

const viewerDown = (reload: () => void) =>
  function ViewerDown({ error }: { error: unknown }) {
    if (error instanceof ViewerNotLoaded)
      return (
        <Frame>
          <StateWord state="failed">The viewer did not load</StateWord>
          <span className="quiet">The studio may have changed since this page was opened.</span>
          <Pill onClick={reload}>Reload the page</Pill>
        </Frame>
      )
    return (
      <Frame>
        <StateWord state="failed">The model could not be shown</StateWord>
        <span className="quiet">{messageOf(error)}</span>
      </Frame>
    )
  }

/** The viewer as `load` reads it; a test hands one that needs neither a file nor WebGL. */
export const modelViewerFrom = (
  load: LoadViewer,
  reload: () => void = () => window.location.reload(),
): ComponentType<MeshViewerProps> => {
  const Viewer = lazy(() =>
    load().catch((cause: unknown) => {
      throw new ViewerNotLoaded(messageOf(cause), { cause })
    }),
  )
  const Down = viewerDown(reload)

  return function ModelViewer(props) {
    return (
      <CatchBoundary
        getResetKey={() => props.modelPath}
        errorComponent={Down}
        onCatch={(error) =>
          telemetry.degraded('playground', '3D viewer could not be opened', { error })
        }
      >
        <Suspense fallback={<Frame busy>Loading the viewer</Frame>}>
          <Viewer {...props} />
        </Suspense>
      </CatchBoundary>
    )
  }
}

export const ModelViewer = modelViewerFrom(() => import('./MeshViewer'))
