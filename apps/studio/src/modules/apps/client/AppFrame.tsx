// A connected app's entry in the shell (connected-apps.md, In the shell and Session handoff): the
// app in a sandboxed full-height iframe, a session handed over by postMessage to its origin only,
// its navigation mirrored in the address bar, and an error state when it never says it is ready.
import { useEffect, useRef, useState } from 'react'
import type { ApiResult } from '../../../client/api'
import { Pill } from '../../../design/controls'
import {
  APP_FRAME_SANDBOX,
  APP_READY_TIMEOUT_MS,
  type AppEntry,
  type AppView,
  appFrameUrl,
  type HandedToken,
  parseAppMessage,
  type StudioMessage,
  type StudioTheme,
  studioPathOf,
} from '../../../shared/apps'
import { telemetry } from '../../../shared/telemetry'
import type { Toast } from '../../../shell/toasts'

type FrameState =
  | { readonly kind: 'loading' }
  | { readonly kind: 'ready' }
  | { readonly kind: 'down'; readonly reason: 'timeout' | 'session' }

export type AppFrameProps = {
  readonly app: AppView
  readonly entry: AppEntry
  /** The studio path after `/apps/<appId>/<entryId>/`, and its query. */
  readonly rest: string
  readonly search: string
  /** The whole studio path (pathname and query), as the address bar shows it. */
  readonly studioPath: string
  readonly theme: StudioTheme
  readonly handToken: (appId: string) => Promise<ApiResult<HandedToken>>
  /** Puts a studio path in the address bar without leaving the page. */
  readonly onNavigate: (studioPath: string) => void
  readonly onNotify: (toast: Toast) => void
  readonly readyTimeoutMs?: number
}

const appPathOf = (entry: AppEntry, rest: string, search: string, origin: string) =>
  new URL(appFrameUrl(origin, entry, rest)).pathname + search

export const AppFrame = ({
  app,
  entry,
  rest,
  search,
  studioPath,
  theme,
  handToken,
  onNavigate,
  onNotify,
  readyTimeoutMs = APP_READY_TIMEOUT_MS,
}: AppFrameProps) => {
  const frame = useRef<HTMLIFrameElement>(null)
  const [state, setState] = useState<FrameState>({ kind: 'loading' })
  const [attempt, setAttempt] = useState(0)
  const here = appPathOf(entry, rest, search, app.origin)
  // The iframe loads where the studio was when it (re)started; later moves travel by message.
  const [source, setSource] = useState(() => app.origin + here)
  // The studio path the app last put in the address bar; any other move is sent to the app.
  const mirrored = useRef(studioPath)
  const ready = useRef(false)
  useEffect(() => {
    ready.current = state.kind === 'ready'
  })

  const post = (message: StudioMessage) => {
    frame.current?.contentWindow?.postMessage(message, app.origin)
  }

  const handOver = async () => {
    const handed = await handToken(app.id)
    if (!handed.ok) {
      telemetry.degraded('apps', 'session could not be handed to an app', {
        appId: app.id,
        status: handed.status,
        code: handed.error.code,
      })
      setState({ kind: 'down', reason: 'session' })
      return
    }
    const { token, expiresAt, member } = handed.value
    post({ type: 'studio:session', token, expiresAt, member, theme })
  }

  useEffect(() => {
    const onMessage = (event: MessageEvent) => {
      if (event.source !== frame.current?.contentWindow) return
      if (event.origin !== app.origin) {
        telemetry.degraded('apps', 'message from the app frame on a foreign origin dropped', {
          appId: app.id,
          origin: event.origin,
        })
        return
      }
      const message = parseAppMessage(event.data)
      if (!message) {
        telemetry.degraded('apps', 'unknown message from an app dropped', { appId: app.id })
        return
      }
      switch (message.type) {
        case 'app:ready':
          telemetry.trace('apps', 'app ready', { appId: app.id, version: message.version })
          setState({ kind: 'ready' })
          void handOver()
          return
        case 'app:token':
          void handOver()
          return
        case 'app:navigate':
          mirrored.current = studioPathOf(app, entry.id, message.path)
          onNavigate(mirrored.current)
          return
        case 'app:notify':
          onNotify({ level: message.level, message: message.message, from: app.name })
      }
    }
    window.addEventListener('message', onMessage)
    return () => window.removeEventListener('message', onMessage)
  })

  // Back, forward or a menu entry in the studio: the app follows, once it is listening.
  useEffect(() => {
    if (studioPath === mirrored.current) return
    mirrored.current = studioPath
    if (ready.current)
      frame.current?.contentWindow?.postMessage(
        { type: 'studio:navigate', path: here } satisfies StudioMessage,
        app.origin,
      )
    else setSource(app.origin + here)
  }, [studioPath, here, app.origin])

  useEffect(() => {
    if (state.kind !== 'loading') return undefined
    const timer = setTimeout(() => {
      telemetry.degraded('apps', 'app did not say it was ready in time', {
        appId: app.id,
        entryId: entry.id,
        timeoutMs: readyTimeoutMs,
      })
      setState({ kind: 'down', reason: 'timeout' })
    }, readyTimeoutMs)
    return () => clearTimeout(timer)
  }, [state.kind, app.id, entry.id, readyTimeoutMs])

  const retry = () => {
    mirrored.current = studioPath
    setSource(app.origin + here)
    setAttempt((count) => count + 1)
    setState({ kind: 'loading' })
  }

  return (
    <div className="app-frame" data-state={state.kind}>
      {state.kind === 'down' ? (
        <section className="app-frame-down" aria-labelledby="app-down">
          <p className="type-title" id="app-down">
            {state.reason === 'timeout'
              ? `${app.name} is not answering.`
              : `${app.name} could not be signed in.`}
          </p>
          <p className="quiet">
            {state.reason === 'timeout'
              ? 'It may be down or still deploying. Try again, or open it on its own.'
              : 'Your session could not be handed to it. Try again; if it keeps failing, ask the owner.'}
          </p>
          <span className="row-actions">
            <Pill variant="primary" onClick={retry}>
              Retry
            </Pill>
            <a className="pill" href={app.origin + here} target="_blank" rel="noopener">
              Open in new tab
            </a>
          </span>
        </section>
      ) : null}
      {state.kind === 'loading' ? <div className="app-frame-skeleton" aria-hidden="true" /> : null}
      <iframe
        key={attempt}
        ref={frame}
        className="app-frame-view"
        title={`${app.name}: ${entry.label}`}
        src={source}
        sandbox={APP_FRAME_SANDBOX}
        allow="clipboard-write"
        hidden={state.kind === 'down'}
      />
    </div>
  )
}
