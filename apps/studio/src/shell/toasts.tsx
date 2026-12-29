// Toasts (connected-apps.md, Messages: app:notify): short notes in one polite live region, each
// gone after a while or at once with Dismiss; state is said in words, never by colour alone.
import { X } from 'lucide-react'
import { createContext, type ReactNode, useCallback, useContext, useMemo, useState } from 'react'

export type ToastLevel = 'info' | 'success' | 'warning' | 'error'

export type Toast = {
  readonly level: ToastLevel
  readonly message: string
  readonly from?: string
  /** It stays until it is taken back, for what goes on for as long as it is shown. */
  readonly stays?: boolean
}

/** How long a toast stays; long enough to read twice. */
export const TOAST_LIFETIME_MS = 6000

/** Older toasts make way beyond this many. */
export const TOASTS_SHOWN_MAX = 3

const levelWords: Record<ToastLevel, string> = {
  info: 'Note',
  success: 'Done',
  warning: 'Careful',
  error: 'Problem',
}

type Shown = Toast & { readonly id: number }

/** Shows a toast; what it answers takes the toast back. */
type Notify = (toast: Toast) => () => void

const ToastContext = createContext<Notify>(() => () => undefined)

export const useToast = () => useContext(ToastContext)

let nextId = 0

export const ToastProvider = ({ children }: { children: ReactNode }) => {
  const [shown, setShown] = useState<ReadonlyArray<Shown>>([])
  const dismiss = useCallback(
    (id: number) => setShown((current) => current.filter((toast) => toast.id !== id)),
    [],
  )
  const notify = useCallback(
    (toast: Toast) => {
      nextId += 1
      const id = nextId
      setShown((current) => [...current, { ...toast, id }].slice(-TOASTS_SHOWN_MAX))
      if (!toast.stays) setTimeout(() => dismiss(id), TOAST_LIFETIME_MS)
      return () => dismiss(id)
    },
    [dismiss],
  )
  const value = useMemo(() => notify, [notify])
  return (
    <ToastContext.Provider value={value}>
      {children}
      <output className="toasts" aria-live="polite" aria-label="Notifications">
        <ol className="toasts-list">
          {shown.map((toast) => (
            <li key={toast.id} className="toast surface" data-level={toast.level}>
              <span className="toast-text">
                <span className="type-label">
                  {levelWords[toast.level]}
                  {toast.from ? ` · ${toast.from}` : ''}
                </span>
                <span>{toast.message}</span>
              </span>
              <button
                type="button"
                className="toast-dismiss"
                aria-label="Dismiss"
                onClick={() => dismiss(toast.id)}
              >
                <X aria-hidden="true" className="inline-icon" />
              </button>
            </li>
          ))}
        </ol>
      </output>
    </ToastContext.Provider>
  )
}
