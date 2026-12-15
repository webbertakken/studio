// Make's Edit mode (information-architecture.md, Make: Edit): the version in focus on the stage, a
// shape drawn over it, and the composer saying what happens inside the shape. The edit becomes the
// work's next version; the page composites it once its run lands (useCompositeLanded).
import { Eraser } from 'lucide-react'
import { type KeyboardEvent, type PointerEvent, useRef, useState } from 'react'
import type { ApiResult } from '../../../client/api'
import { Chip, Composer, type ComposerRefusal } from '../../../design/controls'
import { useRoom } from '../../../design/useRoom'
import { clamp } from '../../../shared/kernel'
import type { EditOperation, EditShape } from '../../../shared/types/editShape'
import type { ModelRole } from '../../../shared/types/modelRoles'
import type { PlaygroundImage } from '../../../shared/types/playground'
import { renderEditMask } from './editing/browser'
import { NO_PICTURE_PARAMETERS, type PictureParameters, usePictureOptions } from './pictureOptions'
import type { PlaygroundApi } from './playgroundApi'
import { titleOf, versionInFocus, versionNumberOf, workInFocus, worksOf } from './thread'
import { priceWords, Versions } from './Work'

type Box = {
  readonly x: number
  readonly y: number
  readonly width: number
  readonly height: number
}
type Point = { readonly x: number; readonly y: number }

/** A drag shorter than this (a fraction of the picture) is a tap: it places a shape of TAP_SIZE. */
const MIN_DRAG = 0.02
/** The side of the shape a tap or a key places, as a fraction of the picture. */
export const TAP_SIZE = 0.2
/** How far an arrow key moves or grows the shape, as a fraction of the picture. */
export const KEY_STEP = 0.02

/** A prompt that starts with "remove" or "delete" takes the thing away; any other changes it. */
export const roleOfEdit = (prompt: string): EditOperation =>
  /^\s*(remove|delete)\b/i.test(prompt) ? 'remove' : 'change'

const unit = (value: number) => clamp(value, 0, 1)

/** The box a drag from one point to another drew, or a tap's box centred on the point. */
export const boxOf = (from: Point, to: Point): Box => {
  const width = Math.abs(to.x - from.x)
  const height = Math.abs(to.y - from.y)
  if (width < MIN_DRAG && height < MIN_DRAG) return centred(to, TAP_SIZE, TAP_SIZE)
  const x = unit(Math.min(from.x, to.x))
  const y = unit(Math.min(from.y, to.y))
  return { x, y, width: Math.min(width, 1 - x), height: Math.min(height, 1 - y) }
}

const centred = (centre: Point, width: number, height: number): Box => ({
  x: clamp(centre.x - width / 2, 0, 1 - width),
  y: clamp(centre.y - height / 2, 0, 1 - height),
  width,
  height,
})

/** An arrow key moves the box; with Shift it grows or shrinks it. */
export const nudged = (box: Box, key: string, grow: boolean): Box => {
  const dx = key === 'ArrowRight' ? KEY_STEP : key === 'ArrowLeft' ? -KEY_STEP : 0
  const dy = key === 'ArrowDown' ? KEY_STEP : key === 'ArrowUp' ? -KEY_STEP : 0
  if (grow) {
    const width = clamp(box.width + dx, MIN_DRAG, 1 - box.x)
    const height = clamp(box.height + dy, MIN_DRAG, 1 - box.y)
    return { ...box, width, height }
  }
  return {
    ...box,
    x: clamp(box.x + dx, 0, 1 - box.width),
    y: clamp(box.y + dy, 0, 1 - box.height),
  }
}

/** The edit's shape on the wire: an ellipse in its box, its prompt and what it does. */
export const editShapeOf = (box: Box, prompt: string): EditShape => ({
  id: 'edit',
  kind: 'circle',
  ...box,
  side: 'left',
  prompt,
  operation: roleOfEdit(prompt),
})

const SHAPE_EMPTY =
  'Draw the shape to edit: drag or tap on the picture, or press Enter to place one in the middle'
const SHAPE_PLACED =
  'The shape to edit: arrows move it, Shift and arrows size it, Escape clears it, or drag again'

/** Where a pointer is over the layer, as a fraction of the picture. */
const pointOf = (event: PointerEvent<HTMLButtonElement>): Point => {
  const rect = event.currentTarget.getBoundingClientRect()
  return {
    x: unit((event.clientX - rect.left) / rect.width),
    y: unit((event.clientY - rect.top) / rect.height),
  }
}

const ARROWS = new Set(['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'])

const ShapeLayer = ({ box, onBox }: { box: Box | null; onBox: (box: Box | null) => void }) => {
  const start = useRef<Point | null>(null)
  const [draft, setDraft] = useState<Box | null>(null)
  const keyed = (event: KeyboardEvent<HTMLButtonElement>) => {
    if (event.key === 'Escape' && box) {
      event.preventDefault()
      onBox(null)
    } else if ((event.key === 'Enter' || event.key === ' ') && !box) {
      event.preventDefault()
      onBox(centred({ x: 0.5, y: 0.5 }, TAP_SIZE, TAP_SIZE))
    } else if (ARROWS.has(event.key) && box) {
      event.preventDefault()
      onBox(nudged(box, event.key, event.shiftKey))
    }
  }
  const shown = draft ?? box
  return (
    <button
      type="button"
      className="edit-layer"
      aria-label={box ? SHAPE_PLACED : SHAPE_EMPTY}
      onKeyDown={keyed}
      onPointerDown={(event) => {
        event.currentTarget.setPointerCapture(event.pointerId)
        start.current = pointOf(event)
        setDraft(null)
      }}
      onPointerMove={(event) => {
        if (start.current) setDraft(boxOf(start.current, pointOf(event)))
      }}
      onPointerUp={(event) => {
        if (!start.current) return
        onBox(boxOf(start.current, pointOf(event)))
        start.current = null
        setDraft(null)
      }}
      onPointerCancel={() => {
        start.current = null
        setDraft(null)
      }}
    >
      <svg viewBox="0 0 1 1" preserveAspectRatio="none" aria-hidden="true">
        {shown ? (
          <ellipse
            className="edit-shape"
            cx={shown.x + shown.width / 2}
            cy={shown.y + shown.height / 2}
            rx={shown.width / 2}
            ry={shown.height / 2}
            vectorEffect="non-scaling-stroke"
          />
        ) : null}
      </svg>
    </button>
  )
}

type EditModeProps = {
  readonly images: ReadonlyArray<PlaygroundImage>
  readonly chosenId: string | undefined
  readonly defaults: Readonly<Record<ModelRole, string | null>>
  readonly api: PlaygroundApi
  /** The parameters of the models the roles run, behind the composer's Options. */
  readonly parameters?: PictureParameters
  readonly onPick: (imageId: string) => void
  readonly onStarted: (image: PlaygroundImage) => Promise<void>
  readonly now: Date
  /** Renders a shape's mask; the browser's canvas unless a test hands its own. */
  readonly renderMask?: typeof renderEditMask
}

const refusalOf = (result: ApiResult<unknown>): ComposerRefusal | undefined =>
  result.ok ? undefined : { message: result.error.error }

export const EditMode = ({
  images,
  chosenId,
  defaults,
  api,
  parameters = NO_PICTURE_PARAMETERS,
  onPick,
  onStarted,
  now,
  renderMask = renderEditMask,
}: EditModeProps) => {
  const work = workInFocus(worksOf(images), chosenId)
  const focus = work ? versionInFocus(work, chosenId) : undefined
  // A running or failed version is not edited: the edit starts from the last version that landed.
  const base =
    focus?.status === 'done' ? focus : work?.versions.findLast((each) => each.status === 'done')
  const [box, setBox] = useState<Box | null>(null)
  const [refusal, setRefusal] = useState<ComposerRefusal | undefined>()
  // The options follow the words: a removal runs the Remove model, any other edit the Change one.
  const [role, setRole] = useState<EditOperation>('change')
  const options = usePictureOptions(defaults[role], parameters)
  useRoom(base?.picturePath ?? null)
  if (!work || !base?.picturePath || base.width === null || base.height === null) {
    return (
      <section className="stage" aria-labelledby="edit-title">
        <div className="stage-art stage-empty">
          <h2 className="type-title" id="edit-title">
            Nothing to edit yet.
          </h2>
          <p className="quiet">
            Make a picture in Image first, or start from a picture of your own.
          </p>
        </div>
      </section>
    )
  }
  const next = versionNumberOf(work, work.versions.at(-1)?.id ?? '') + 1
  const submit = async (prompt: string) => {
    if (!box) {
      setRefusal({ message: 'Draw a shape on the picture first: drag or tap where to edit.' })
      return false
    }
    const asked = options.read()
    if (!asked.ok) {
      setRefusal({ message: asked.violation })
      return false
    }
    const shape = editShapeOf(box, prompt)
    const mask = await renderMask(shape, base.width ?? 0, base.height ?? 0)
    const result = await api.edit(
      base.id,
      { prompt, role: roleOfEdit(prompt), shape, parameters: asked.value },
      mask,
    )
    setRefusal(refusalOf(result))
    if (!result.ok) return false
    setBox(null)
    await onStarted(result.value.image)
    return true
  }
  return (
    <div className="make">
      <div className="make-body">
        {work.versions.length > 1 ? (
          <Versions work={work} current={base.id} onPick={onPick} />
        ) : null}
        <section className="stage" aria-labelledby="edit-title">
          <div className="stage-art edit-stage">
            <div
              className="edit-canvas"
              style={{ ['--ratio' as string]: String(base.width / base.height) }}
            >
              <img
                src={base.picturePath}
                alt={base.prompt ?? 'Uploaded picture'}
                width={base.width}
                height={base.height}
                draggable={false}
              />
              <ShapeLayer box={box} onBox={setBox} />
            </div>
          </div>
          <div className="stage-bar">
            <div className="stage-title">
              <h2 className="type-title" id="edit-title">
                {titleOf(work)}
              </h2>
              <p className="quiet type-label">
                Editing version {versionNumberOf(work, base.id)} of {work.versions.length}
              </p>
            </div>
          </div>
        </section>
      </div>
      <div className="make-composer">
        <Composer
          placeholder={
            box
              ? 'Say what happens inside the shape; start with "remove" to take it away'
              : 'Drag or tap on the picture to draw the shape, then say what happens inside it'
          }
          action={`Make version ${next}`}
          meta={priceWords(defaults[role], role, now.toISOString())}
          refusal={refusal}
          panel={options.panel}
          onPrompt={(prompt) => setRole(roleOfEdit(prompt))}
          onSubmit={submit}
          chips={
            <>
              {box ? (
                <Chip icon={Eraser} onClick={() => setBox(null)}>
                  Clear shape
                </Chip>
              ) : null}
              {options.chip}
            </>
          }
        />
      </div>
    </div>
  )
}
