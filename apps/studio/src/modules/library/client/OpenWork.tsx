import { ChevronLeft, ChevronRight, X } from 'lucide-react'
import { type ReactNode, useEffect, useRef } from 'react'
// The open work (information-architecture.md, Explore): a dialog at the wall's edge, since it covers part of the page:
// what lies under it cannot be reached until it closes. Escape, Close or a press on the wall closes it, and the focus
// goes back to the tile. Newer and Older walk the wall without closing it.
import { ReportButton } from '../../reports/client/ReportEntry'

const Step = ({
  label,
  icon: Icon,
  onStep,
}: {
  label: string
  icon: typeof X
  onStep: (() => void) | null
}) => (
  <button
    type="button"
    className="library-close"
    aria-label={label}
    // Turned off, it would drop the focus of whoever walked here by keyboard.
    aria-disabled={onStep === null || undefined}
    onClick={onStep ?? undefined}
  >
    <Icon aria-hidden="true" className="inline-icon" />
  </button>
)

export const OpenWork = ({
  titleId,
  onNewer,
  onOlder,
  onClose,
  children,
}: {
  titleId: string
  /** Opens the stack before this one on the wall; null on the first. */
  onNewer: (() => void) | null
  onOlder: (() => void) | null
  onClose: () => void
  children: ReactNode
}) => {
  const dialog = useRef<HTMLDialogElement>(null)
  const close = useRef(onClose)
  useEffect(() => {
    close.current = onClose
  }, [onClose])
  useEffect(() => {
    const element = dialog.current
    if (!element) return undefined
    // A press on the wall lands on the dialog's own backdrop; the keyboard has Escape and Close.
    const onPress = (event: MouseEvent) => {
      if (event.target === element) close.current()
    }
    element.addEventListener('click', onPress)
    if (!element.open) element.showModal()
    return () => {
      element.removeEventListener('click', onPress)
      element.close()
    }
  }, [])
  return (
    <dialog
      ref={dialog}
      className="library-panel open-work"
      aria-labelledby={titleId}
      onCancel={(event) => {
        event.preventDefault()
        onClose()
      }}
    >
      <div className="open-work-body">
        <div className="open-work-bar">
          <Step label="Newer" icon={ChevronLeft} onStep={onNewer} />
          <Step label="Older" icon={ChevronRight} onStep={onOlder} />
          <ReportButton dialog="An open work" />
          <Step label="Close" icon={X} onStep={onClose} />
        </div>
        {children}
      </div>
    </dialog>
  )
}
