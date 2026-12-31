/**
 * Text as wide in the capture's copy as on screen (docs/specs/012-reports/reports.md, The picture).
 * The copy is an image, which a browser lays out at a scale of 1. On a screen of that scale Chrome gives each letter
 * whole pixels, on the page and in the copy alike; at any other scale the page's letters take their exact widths
 * while the copy's still take whole pixels. A title of 319.5 px came out 323 px wide, past its box.
 */

/** Exact letter widths, whatever the scale the copy is laid out at. */
const EXACT_WIDTHS = '*, *::before, *::after { text-rendering: geometricPrecision !important }'

/** Give the copy the exact letter widths a page has at `devicePixelRatio`. */
export function applyCaptureTextWidths(copy: Node, devicePixelRatio: number): void {
  if (!(copy instanceof Element) || devicePixelRatio === 1) return
  const style = copy.ownerDocument.createElement('style')
  style.textContent = EXACT_WIDTHS
  copy.appendChild(style)
}
