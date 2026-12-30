import { X } from 'lucide-react'
import { type ReactNode, useEffect, useId, useRef } from 'react'
import { handsFree } from '../handsFree'

/**
 * What a person opened to read or to change something, in the place of the notes. It takes the focus as it opens, so that
 * a screen reader begins there; `Escape` closes it, and the focus goes back to where it came from.
 */

type Props = {
  readonly title: string
  readonly note?: ReactNode
  readonly onClose: () => void
  readonly children: ReactNode
}

export const Panel = ({ title, note, onClose, children }: Props) => {
  const heading = useRef<HTMLHeadingElement>(null)
  const id = useId()
  useEffect(() => {
    const before = document.activeElement
    heading.current?.focus({ preventScroll: true })
    heading.current?.scrollIntoView?.({ block: 'nearest' })
    return () => {
      if (before instanceof HTMLElement && before.isConnected && before !== document.body)
        before.focus({ preventScroll: true })
    }
  }, [])
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape' && document.querySelector('dialog[open]') === null) onClose()
    }
    document.addEventListener('keydown', onKey)
    return () => document.removeEventListener('keydown', onKey)
  }, [onClose])
  return (
    <section className="cast-panel" aria-labelledby={id}>
      <header>
        <h3 id={id} ref={heading} tabIndex={-1}>
          {title}
        </h3>
        {note ? <span className="cast-quiet">{note}</span> : null}
        <button
          type="button"
          className="cast-icon"
          aria-label={`Close: ${title}`}
          {...handsFree}
          onClick={onClose}
        >
          <X aria-hidden />
        </button>
      </header>
      {children}
    </section>
  )
}
