/**
 * Wrapping rows kept on the row the reader sees, in the capture's copy of the page
 * (docs/specs/012-reports/reports.md, The picture). The copy is drawn as an image, without the
 * browser's page zoom, and pins each element's computed width. At a fractional zoom the browser
 * snaps a row's gaps to device pixels, while the copy lays them out at their declared size: the
 * items of a shrink-to-fit row (a bar of filter chips) then measure a hair wider than the row, and
 * the last one drops to a second row, drawn over what lies below.
 *
 * Every wrapping flex row whose items show on one row rides a temporary attribute of the live
 * element; the copy keeps each marked row from wrapping (`applyCaptureRows`). A row that wraps on
 * screen still wraps in the copy, as text does (`captureLines`). The live page is left exactly as
 * it was.
 */

/** The temporary mark of a wrapping row that shows on one row. */
export const CAPTURE_ONE_ROW_ATTRIBUTE = 'data-capture-one-row'

const WRAPPING = new Set(['wrap', 'wrap-reverse'])
const ROW_DIRECTIONS = new Set(['row', 'row-reverse'])
const FLEX_DISPLAYS = new Set(['flex', 'inline-flex'])
const OUT_OF_FLOW = new Set(['absolute', 'fixed'])

/** The boxes of a flex container's items on screen: its in-flow children that take up room. */
function itemBoxes(container: Element): DOMRect[] {
  const boxes: DOMRect[] = []
  for (const child of container.children) {
    if (OUT_OF_FLOW.has(getComputedStyle(child).position)) continue
    const box = child.getBoundingClientRect()
    if (box.height > 0) boxes.push(box)
  }
  return boxes
}

/**
 * A flex row that may wrap, with two or more items showing on one row: every item's box overlaps
 * the band from the lowest top to the highest bottom, whatever the items' heights or order.
 */
export function isOneWrappingRow(element: Element): boolean {
  const style = getComputedStyle(element)
  if (!FLEX_DISPLAYS.has(style.display)) return false
  if (!WRAPPING.has(style.flexWrap) || !ROW_DIRECTIONS.has(style.flexDirection)) return false
  const boxes = itemBoxes(element)
  if (boxes.length < 2) return false
  const lowestTop = Math.max(...boxes.map((box) => box.top))
  const highestBottom = Math.min(...boxes.map((box) => box.bottom))
  return lowestTop < highestBottom
}

/** Mark every wrapping row that shows on one row; returns the unmarking. */
export function markCaptureRows(
  document: Document,
  oneRow: (element: Element) => boolean = isOneWrappingRow,
): () => void {
  const marked: Element[] = []
  for (const element of document.body.querySelectorAll('*')) {
    if (!oneRow(element)) continue
    element.setAttribute(CAPTURE_ONE_ROW_ATTRIBUTE, '')
    marked.push(element)
  }
  return () => {
    for (const element of marked) element.removeAttribute(CAPTURE_ONE_ROW_ATTRIBUTE)
  }
}

/** Keep each marked row of the copy on one row, and drop the marks. */
export function applyCaptureRows(copy: Node): void {
  if (!(copy instanceof Element)) return
  const oneRow = [copy, ...copy.querySelectorAll(`[${CAPTURE_ONE_ROW_ATTRIBUTE}]`)].filter(
    (element) => element.hasAttribute(CAPTURE_ONE_ROW_ATTRIBUTE),
  )
  for (const element of oneRow) {
    element.removeAttribute(CAPTURE_ONE_ROW_ATTRIBUTE)
    if (element instanceof HTMLElement || element instanceof SVGElement) {
      element.style.setProperty('flex-wrap', 'nowrap', 'important')
    }
  }
}
