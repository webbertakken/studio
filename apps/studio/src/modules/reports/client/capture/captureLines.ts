/**
 * Text kept on the lines the reader sees, in the capture's copy of the page
 * (docs/specs/012-reports/reports.md, The picture). The copy is drawn as an image, without the
 * browser's page zoom, and pins each element's computed width: at a fractional zoom its text lays
 * out a hair wider than that width, and the last word of a one-line label drops to a second line.
 *
 * Every element whose own text and inline boxes show on one line rides a temporary attribute of the
 * live element, naming how the copy keeps it on one line (`oneLineWhiteSpace`); the copy keeps each
 * marked element on one line with every space it shows (`applyCaptureLines`). A box inside it that
 * holds lines of its own names its own `white-space`, or it would inherit the line's. Text that wraps
 * on screen still wraps in the copy. The live page is left exactly as it was.
 */

/** The temporary mark of what shows on one line, and of the boxes in it; its value is the copy's `white-space`. */
export const CAPTURE_ONE_LINE_ATTRIBUTE = 'data-capture-one-line'

/** The one-line `white-space` of text that keeps its spaces, and of text that collapses them. */
const ONE_LINE_KEEPING_SPACES = 'pre'
const ONE_LINE_COLLAPSING_SPACES = 'nowrap'

/** The `white-space` values that keep every space the text holds. */
const KEEPS_SPACES = new Set(['pre', 'pre-wrap', 'break-spaces'])

/**
 * The `white-space` that keeps text on one line and collapses its spaces as the screen does: the
 * `white-space` shorthand sets both, and `nowrap` alone would collapse the leading space of a `pre`
 * span (" is drawing" after a name would read "Ois drawing").
 */
function oneLineWhiteSpace(shown: string): string {
  return KEEPS_SPACES.has(shown) ? ONE_LINE_KEEPING_SPACES : ONE_LINE_COLLAPSING_SPACES
}

const INLINE_DISPLAYS = new Set([
  'inline',
  'inline-block',
  'inline-flex',
  'inline-grid',
  'inline-table',
])
const OUT_OF_FLOW = new Set(['absolute', 'fixed'])

/** Whether an element stands in a line of text: an inline box in the flow. */
function isInlineBox(element: Element): boolean {
  const style = getComputedStyle(element)
  return INLINE_DISPLAYS.has(style.display) && !OUT_OF_FLOW.has(style.position)
}

/** The boxes a text takes on screen, one per line. */
function textBoxes(text: Node): ReadonlyArray<DOMRect> {
  if ((text.textContent ?? '').trim() === '') return []
  const range = document.createRange()
  range.selectNodeContents(text)
  return [...range.getClientRects()]
}

const holdsCentreOf = (box: DOMRect, other: DOMRect): boolean => {
  const centre = (other.top + other.bottom) / 2
  return box.top < centre && centre < box.bottom
}

/** Whether two boxes stand on one line, whatever their heights: a tall icon and the text at its foot do. */
const shareLine = (left: DOMRect, right: DOMRect): boolean =>
  holdsCentreOf(left, right) || holdsCentreOf(right, left)

/** The lines an element's own text and inline boxes take on screen; 0 without text of its own or two boxes. */
function inlineLines(element: Element): number {
  const boxes: DOMRect[] = []
  let holdsText = false
  for (const node of element.childNodes) {
    if (node.nodeType === Node.TEXT_NODE) {
      const shown = textBoxes(node).filter((box) => box.width > 0)
      holdsText ||= shown.length > 0
      boxes.push(...shown)
    } else if (node instanceof Element && isInlineBox(node)) {
      boxes.push(...[...node.getClientRects()].filter((box) => box.width > 0))
    }
  }
  if (!holdsText && boxes.length < 2) return 0
  let lines = 1
  for (const [index, box] of boxes.entries()) {
    const before = boxes[index - 1]
    if (before && !shareLine(before, box)) lines += 1
  }
  return lines
}

/** Mark every element that shows on one line, and the boxes in it; returns the unmarking. */
export function markCaptureLines(
  document: Document,
  linesOf: (element: Element) => number = inlineLines,
): () => void {
  const oneLine = new Set<Element>()
  const marks = new Map<Element, string>()
  for (const element of document.body.querySelectorAll('*')) {
    if (linesOf(element) === 1) {
      oneLine.add(element)
      marks.set(element, oneLineWhiteSpace(getComputedStyle(element).whiteSpace))
    } else if (element.parentElement && oneLine.has(element.parentElement)) {
      marks.set(element, getComputedStyle(element).whiteSpace)
    }
  }
  for (const [element, whiteSpace] of marks) {
    element.setAttribute(CAPTURE_ONE_LINE_ATTRIBUTE, whiteSpace)
  }
  return () => {
    for (const element of marks.keys()) element.removeAttribute(CAPTURE_ONE_LINE_ATTRIBUTE)
  }
}

/** Give each marked element of the copy its `white-space`, and drop the marks. */
export function applyCaptureLines(copy: Node): void {
  if (!(copy instanceof Element)) return
  for (const element of [copy, ...copy.querySelectorAll(`[${CAPTURE_ONE_LINE_ATTRIBUTE}]`)]) {
    const whiteSpace = element.getAttribute(CAPTURE_ONE_LINE_ATTRIBUTE)
    if (whiteSpace === null) continue
    element.removeAttribute(CAPTURE_ONE_LINE_ATTRIBUTE)
    if (element instanceof HTMLElement || element instanceof SVGElement) {
      element.style.setProperty('white-space', whiteSpace, 'important')
    }
  }
}
