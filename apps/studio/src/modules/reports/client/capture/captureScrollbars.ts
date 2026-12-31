/**
 * Scrollbars as the reader sees them, carried into the capture's copy of the page
 * (docs/specs/012-reports/reports.md, The picture). The copy pins every box at the size it has on
 * screen, so a line a hair wider than there gave a box scrollbars it never had; and the copy stands unscrolled,
 * its content moved instead, so a bar that does show drew its thumb at the start.
 *
 * Every scroller rides a temporary attribute of the live element naming the bars it shows. In the copy an axis
 * without a bar is cut off, as on screen, and an axis with one keeps it, its thumb held where the live one stands
 * (`applyCaptureScrollbars`). The live page is left exactly as it was.
 */

/**
 * The temporary mark of a scroller: its bar across and its bar down, each as `ShownBar` parts or `NO_BAR`, and the
 * edge of its thumb.
 */
export const CAPTURE_SCROLLBARS_ATTRIBUTE = 'data-capture-scrollbars'

const NO_BAR = 'none'

/** Less than this between a box's edges and its content is a rounding, no bar. */
const THINNEST_BAR_PX = 2

/** A bar on screen, in CSS pixels along its track: the way to its thumb, the thumb, and the way from it. */
type ShownBar = readonly [before: number, thumb: number, after: number]

/** One axis of a scroller, as the live page measures it. */
type ScrollAxis = {
  readonly barThickness: number
  readonly viewed: number
  readonly content: number
  readonly scrolled: number
  readonly shortestThumb: number
  /** Whether it has a bar while there is nothing to scroll; without, its room may be kept free all the same. */
  readonly isAlways: boolean
  /** What the bar keeps free at either end of its track. */
  readonly ends: readonly [start: number, end: number]
}

const pixels = (length: string): number => Number.parseFloat(length) || 0

const canScroll = (overflow: string): boolean => overflow === 'auto' || overflow === 'scroll'

/** Where the bar of an axis stands, laid out as a browser does. */
function shownBar(axis: ScrollAxis): ShownBar | null {
  const { barThickness, viewed, content, scrolled, shortestThumb, isAlways, ends } = axis
  if (barThickness < THINNEST_BAR_PX) return null
  const [start, end] = ends
  const track = viewed - start - end
  const unseen = content - viewed
  if (unseen <= 0) return isAlways ? [start, track, end] : null
  const thumb = Math.min(track, Math.max(shortestThumb, (track * viewed) / content))
  const before = start + (track - thumb) * (scrolled / unseen)
  return [before, thumb, viewed - thumb - before]
}

const partOf = (bar: ShownBar | null): string =>
  bar === null ? NO_BAR : bar.map((length) => length.toFixed(2)).join(',')

/** The mark of a scroller; `null` for a box that never scrolls. */
function markOf(element: HTMLElement): string | null {
  const style = getComputedStyle(element)
  if (!canScroll(style.overflowX) && !canScroll(style.overflowY)) return null
  const thumb = getComputedStyle(element, '::-webkit-scrollbar-thumb')
  const track = getComputedStyle(element, '::-webkit-scrollbar-track')
  const edgesAcross = pixels(style.borderLeftWidth) + pixels(style.borderRightWidth)
  const edgesDown = pixels(style.borderTopWidth) + pixels(style.borderBottomWidth)
  const across = shownBar({
    barThickness: element.offsetHeight - element.clientHeight - edgesDown,
    viewed: element.clientWidth,
    content: element.scrollWidth,
    scrolled: element.scrollLeft,
    shortestThumb: pixels(thumb.minWidth),
    isAlways: style.overflowX === 'scroll',
    ends: [pixels(track.marginLeft), pixels(track.marginRight)],
  })
  const down = shownBar({
    barThickness: element.offsetWidth - element.clientWidth - edgesAcross,
    viewed: element.clientHeight,
    content: element.scrollHeight,
    scrolled: element.scrollTop,
    shortestThumb: pixels(thumb.minHeight),
    isAlways: style.overflowY === 'scroll',
    ends: [pixels(track.marginTop), pixels(track.marginBottom)],
  })
  // A scale of 1.25 reads an edge of 2 px as 1.6, which the copy, on whole pixels, would draw as 1.
  return `${partOf(across)} ${partOf(down)} ${Math.round(pixels(thumb.borderLeftWidth))}`
}

/** Mark every scroller with the bars it shows; returns the unmarking. */
export function markCaptureScrollbars(document: Document): () => void {
  const marked: HTMLElement[] = []
  for (const element of document.body.querySelectorAll<HTMLElement>('*')) {
    if (!(element instanceof HTMLElement)) continue
    const mark = markOf(element)
    if (mark === null) continue
    element.setAttribute(CAPTURE_SCROLLBARS_ATTRIBUTE, mark)
    marked.push(element)
  }
  return () => {
    for (const element of marked) element.removeAttribute(CAPTURE_SCROLLBARS_ATTRIBUTE)
  }
}

/**
 * The rules both bars of a scroller share. The capture library writes a rule for the arrow button at either end of a
 * bar, and a button with a rule is drawn, though the page has none: it would take 15 px from each end of the track.
 */
const sharedRules = (name: string, edge: string): string[] => [
  `.${name}::-webkit-scrollbar-button { display: none }`,
  `.${name}::-webkit-scrollbar-thumb { border-width: ${edge}px }`,
]

/** The rules that hold one bar's thumb: a track as long as the thumb, which then fills it. */
function barRules(name: string, part: string, axis: 'across' | 'down'): string[] {
  if (part === NO_BAR) return []
  const [before, thumb, after] = part.split(',')
  const [direction, start, end, length] =
    axis === 'across'
      ? ['horizontal', 'left', 'right', 'width']
      : ['vertical', 'top', 'bottom', 'height']
  return [
    `.${name}::-webkit-scrollbar-track:${direction} { margin-${start}: ${before}px; margin-${end}: ${after}px }`,
    `.${name}::-webkit-scrollbar-thumb:${direction} { min-${length}: ${thumb}px }`,
  ]
}

/** Give each marked scroller of the copy the bars it shows on screen and no other, and drop the marks. */
export function applyCaptureScrollbars(copy: Node): void {
  if (!(copy instanceof Element)) return
  const rules: string[] = []
  const scrollers = copy.querySelectorAll<HTMLElement>(`[${CAPTURE_SCROLLBARS_ATTRIBUTE}]`)
  for (const [index, scroller] of scrollers.entries()) {
    const mark = scroller.getAttribute(CAPTURE_SCROLLBARS_ATTRIBUTE) ?? ''
    const [across = NO_BAR, down = NO_BAR, edge = '0'] = mark.split(' ')
    scroller.removeAttribute(CAPTURE_SCROLLBARS_ATTRIBUTE)
    scroller.style.overflowX = across === NO_BAR ? 'hidden' : 'scroll'
    scroller.style.overflowY = down === NO_BAR ? 'hidden' : 'scroll'
    const name = `capture-scrollbars-${index}`
    scroller.classList.add(name)
    const bars = [...barRules(name, across, 'across'), ...barRules(name, down, 'down')]
    if (bars.length > 0) rules.push(...sharedRules(name, edge), ...bars)
  }
  if (rules.length === 0) return
  const style = copy.ownerDocument.createElement('style')
  style.textContent = rules.join('\n')
  copy.appendChild(style)
}
