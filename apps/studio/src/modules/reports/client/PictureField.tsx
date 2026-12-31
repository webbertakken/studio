import { Camera, ImageUp, X } from 'lucide-react'
import { type MouseEvent, useEffect, useEffectEvent, useId, useRef, useState } from 'react'
import { PICTURE_TYPES } from '../../../shared/reports/reportsApi'
import type { PictureOfReport } from './usePicture'

/** A press with a pointer leaves the caret in the words that are being written. */
const keepCaret = (event: MouseEvent) => event.preventDefault()

const fileIn = (transfer: DataTransfer | null): File | undefined => transfer?.files[0]

type Props = {
  readonly field: PictureOfReport
  readonly isOnOpen: boolean
  readonly onOnOpen: (isOn: boolean) => void
}

/** The picture that goes along, as large as it is sent, with every way to have another one or none. */
export const PictureField = ({ field, isOnOpen, onOnOpen }: Props) => {
  const { state, takePage, takeFile, remove } = field
  const bring = useEffectEvent(takeFile)
  const area = useRef<HTMLFieldSetElement>(null)
  const file = useRef<HTMLInputElement>(null)
  const take = useRef<HTMLButtonElement>(null)
  const switchId = useId()
  const [isLarge, setLarge] = useState(false)
  const isTaking = state.is === 'taking'

  // A large picture takes a place of its own, which may lie below what is seen of the form.
  useEffect(() => {
    if (isLarge) area.current?.scrollIntoView({ block: 'start' })
  }, [isLarge])

  // Pasted or dropped anywhere on the form; a paste of words stays with the field it lands in.
  useEffect(() => {
    const form = area.current?.closest('dialog')
    if (!form) return undefined
    const onPaste = (event: ClipboardEvent) => {
      const pasted = fileIn(event.clipboardData)
      if (!pasted) return
      event.preventDefault()
      bring(pasted)
    }
    const onOver = (event: DragEvent) => {
      if (event.dataTransfer?.types.includes('Files')) event.preventDefault()
    }
    const onDrop = (event: DragEvent) => {
      const dropped = fileIn(event.dataTransfer)
      if (!dropped) return
      event.preventDefault()
      bring(dropped)
    }
    const listening = new AbortController()
    const { signal } = listening
    form.addEventListener('paste', onPaste, { signal })
    form.addEventListener('dragover', onOver, { signal })
    form.addEventListener('drop', onDrop, { signal })
    return () => listening.abort()
  }, [])

  return (
    <fieldset className="report-picture" ref={area}>
      <legend className="type-title">Picture of the page</legend>
      <div className="report-frame" data-large={isLarge || undefined}>
        {state.is === 'there' ? (
          <button
            type="button"
            className="report-shot"
            aria-pressed={isLarge}
            aria-label={isLarge ? 'Show the picture small' : 'Show the picture large'}
            onClick={() => setLarge(!isLarge)}
          >
            <img src={state.picture.data} alt="What goes along: the page as it was seen" />
          </button>
        ) : (
          <p className="quiet">
            {isTaking ? 'Taking a picture of the page…' : 'No picture goes along.'}
          </p>
        )}
      </div>
      <div className="row-actions">
        <button
          type="button"
          className="chip"
          ref={take}
          aria-disabled={isTaking}
          onMouseDown={keepCaret}
          onClick={() => {
            if (!isTaking) takePage()
          }}
        >
          <Camera className="inline-icon" aria-hidden="true" />
          <span>{state.is === 'there' ? 'Take it again' : 'Take a picture'}</span>
        </button>
        <button
          type="button"
          className="chip"
          onMouseDown={keepCaret}
          onClick={() => file.current?.click()}
        >
          <ImageUp className="inline-icon" aria-hidden="true" />
          <span>Choose a file</span>
        </button>
        {state.is === 'there' ? (
          <button
            type="button"
            className="chip"
            onMouseDown={keepCaret}
            onClick={() => {
              remove()
              take.current?.focus()
            }}
          >
            <X className="inline-icon" aria-hidden="true" />
            <span>Remove</span>
          </button>
        ) : null}
        <input
          ref={file}
          type="file"
          accept={PICTURE_TYPES.join(',')}
          hidden
          onChange={(event) => {
            const [chosen] = event.target.files ?? []
            event.target.value = ''
            if (chosen) takeFile(chosen)
          }}
        />
      </div>
      <output className="type-label quiet">
        {state.is === 'failed' ? (
          <span className="row-refusal">{state.why}</span>
        ) : state.is === 'there' && state.picture.source === 'uploaded' ? (
          'Your picture is added.'
        ) : (
          'You can paste or drop one here as well.'
        )}
      </output>
      <label className="report-switch" htmlFor={switchId}>
        <input
          id={switchId}
          type="checkbox"
          role="switch"
          className="switch"
          checked={isOnOpen}
          aria-checked={isOnOpen}
          onChange={(event) => {
            onOnOpen(event.target.checked)
            if (event.target.checked && state.is === 'none') takePage()
          }}
        />
        <span>Start each report with a picture</span>
      </label>
    </fieldset>
  )
}
