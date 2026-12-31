/**
 * Where things sit on the reader's screen, carried into the capture's copy of the page
 * (docs/specs/012-reports/reports.md, The picture). The copy is drawn unscrolled from the
 * top of the document, so:
 *
 * - a scrolled window moves every non-fixed child of the body up by the scroll (fixed layers keep
 *   their place on screen);
 * - a fixed part inside something that moves is moved back, for the copy holds it by what moved;
 * - a scrolled container is restored by the capture itself (`restoreScrollPosition`);
 * - a stuck sticky element keeps the place it is stuck at, measured against its unstuck place.
 *
 * Each shift rides on a temporary attribute of the live element, which the copy turns into a
 * transform (`applyCaptureShift`); the live page is left exactly as it was.
 */

/** The temporary mark of a capture shift: `<x>,<y>` in CSS pixels. */
export const CAPTURE_SHIFT_ATTRIBUTE = 'data-capture-shift'

type Shift = { x: number; y: number }

/** The layout viewport the reader sees: the root element's client box, else the window. */
export function viewportOf(
  root: { readonly clientWidth: number; readonly clientHeight: number },
  view: { readonly innerWidth: number; readonly innerHeight: number },
): { width: number; height: number } {
  return {
    width: root.clientWidth || view.innerWidth,
    height: root.clientHeight || view.innerHeight,
  }
}

const isPositioned = (element: Element, position: string): boolean =>
  getComputedStyle(element).position === position

/**
 * How far a sticky element is stuck: its place now against its unstuck place. The unstuck place is
 * read with `position: static` set and cleared within one task, so no frame ever shows it.
 */
function stuckShift(element: HTMLElement): Shift {
  const stuck = element.getBoundingClientRect()
  const inline = element.style.position
  element.style.position = 'static'
  const unstuck = element.getBoundingClientRect()
  element.style.position = inline
  return { x: stuck.left - unstuck.left, y: stuck.top - unstuck.top }
}

const isMoved = (shift: Shift | undefined): boolean =>
  shift !== undefined && (shift.x !== 0 || shift.y !== 0)

/** Whether an element holds the fixed ones in it by its own style, on screen as in the copy. */
const holdsFixed = (element: Element): boolean => {
  const { transform, filter, perspective, contain } = getComputedStyle(element)
  return (
    [transform, filter, perspective].some((value) => value !== '' && value !== 'none') ||
    /paint|layout|strict|content/.test(contain)
  )
}

/** The moved part that will hold a fixed one in the copy, or null when the window or another one does. */
function holderOf(element: HTMLElement, moved: (one: HTMLElement) => boolean): HTMLElement | null {
  for (let one = element.parentElement; one; one = one.parentElement) {
    if (moved(one)) return one
    if (holdsFixed(one)) return null
  }
  return null
}

/** Mark every shift the copy needs; returns the function that removes the marks. */
export function markCaptureShifts(document: Document): () => void {
  const view = document.defaultView
  const shifts = new Map<HTMLElement, Shift>()
  const add = (element: HTMLElement, shift: Shift) => {
    const previous = shifts.get(element) ?? { x: 0, y: 0 }
    shifts.set(element, { x: previous.x + shift.x, y: previous.y + shift.y })
  }

  const scroll = { x: view?.scrollX ?? 0, y: view?.scrollY ?? 0 }
  if (scroll.x !== 0 || scroll.y !== 0) {
    for (const child of document.body.children) {
      if (child instanceof HTMLElement && !isPositioned(child, 'fixed')) {
        add(child, { x: -scroll.x, y: -scroll.y })
      }
    }
  }
  for (const element of document.body.querySelectorAll<HTMLElement>('*')) {
    if (isPositioned(element, 'sticky')) add(element, stuckShift(element))
  }

  // In the copy a moved part holds the fixed ones in it, as the window does on screen.
  for (const element of document.body.querySelectorAll<HTMLElement>('*')) {
    if (!isPositioned(element, 'fixed')) continue
    const holder = holderOf(element, (one) => isMoved(shifts.get(one)))
    if (holder === null) continue
    const { left, top } = holder.getBoundingClientRect()
    add(element, { x: -left - holder.clientLeft, y: -top - holder.clientTop })
  }

  const marked: HTMLElement[] = []
  for (const [element, shift] of shifts) {
    if (shift.x === 0 && shift.y === 0) continue
    element.setAttribute(CAPTURE_SHIFT_ATTRIBUTE, `${shift.x},${shift.y}`)
    marked.push(element)
  }
  return () => {
    for (const element of marked) element.removeAttribute(CAPTURE_SHIFT_ATTRIBUTE)
  }
}

/** Turn a copied element's shift mark into a transform applied after its own, and drop the mark. */
export function applyCaptureShift(copy: Node): void {
  if (!(copy instanceof HTMLElement)) return
  const mark = copy.getAttribute(CAPTURE_SHIFT_ATTRIBUTE)
  if (mark === null) return
  copy.removeAttribute(CAPTURE_SHIFT_ATTRIBUTE)
  const [x = 0, y = 0] = mark.split(',').map(Number)
  const own = copy.style.transform
  const translate = `translate(${x}px, ${y}px)`
  copy.style.transform = own && own !== 'none' ? `${translate} ${own}` : translate
}
