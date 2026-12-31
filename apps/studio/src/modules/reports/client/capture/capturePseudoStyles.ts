/**
 * List bullets and placeholders as the reader sees them, carried into the capture's copy of the page
 * (docs/specs/012-reports/reports.md, The picture). The copy takes each element's computed styles but none of its
 * `::marker` or `::placeholder`, so a bullet styled apart from its text (`marker:text-…`) would draw in the text's
 * colour, and a grey placeholder as words somebody typed.
 *
 * An element with such a part rides a temporary attribute holding the part's rule; the copy turns every such mark into
 * a class and that rule (`applyCapturePseudoStyles`). The live page is left exactly as it was.
 */

/** The temporary mark of an element with a part of its own look: that part's rule, to restore in the copy. */
export const CAPTURE_PSEUDO_ATTRIBUTE = 'data-capture-pseudo'

/** The properties both parts take that change how they look. */
const TEXT_PROPERTIES: ReadonlyArray<string> = [
  'color',
  'font-family',
  'font-size',
  'font-style',
  'font-weight',
]

/** A part of an element whose look the copy loses. */
type LostPart = {
  readonly pseudo: string
  readonly properties: ReadonlyArray<string>
  readonly has: (element: Element, own: CSSStyleDeclaration) => boolean
}

const LOST_PARTS: ReadonlyArray<LostPart> = [
  {
    pseudo: '::marker',
    properties: TEXT_PROPERTIES,
    has: (_element, own) => own.getPropertyValue('display') === 'list-item',
  },
  {
    pseudo: '::placeholder',
    // The copy's field names the fill of its letters, which its placeholder inherits over a colour of its own.
    properties: [...TEXT_PROPERTIES, '-webkit-text-fill-color', 'opacity'],
    has: (element) => element.hasAttribute('placeholder'),
  },
]

/** The rule of the element's part that looks different from the element itself, or `''`. */
function partRule(element: Element): string {
  const own = getComputedStyle(element)
  const lost = LOST_PARTS.find((part) => part.has(element, own))
  if (!lost) return ''
  const part = getComputedStyle(element, lost.pseudo)
  const declarations = lost.properties.flatMap((property) => {
    const value = part.getPropertyValue(property)
    return value && value !== own.getPropertyValue(property) ? [`${property}: ${value}`] : []
  })
  return declarations.length === 0 ? '' : `${lost.pseudo} { ${declarations.join('; ')} }`
}

/** Mark every element with a bullet or a placeholder styled apart from it; returns the unmarking. */
export function markCapturePseudoStyles(document: Document): () => void {
  const marked: Element[] = []
  for (const element of document.body.querySelectorAll('*')) {
    const rule = partRule(element)
    if (rule === '') continue
    element.setAttribute(CAPTURE_PSEUDO_ATTRIBUTE, rule)
    marked.push(element)
  }
  return () => {
    for (const element of marked) element.removeAttribute(CAPTURE_PSEUDO_ATTRIBUTE)
  }
}

/** Give each marked element in the copy a class and its part's rule, and drop the marks. */
export function applyCapturePseudoStyles(copy: Node): void {
  if (!(copy instanceof Element)) return
  const marked = [copy, ...copy.querySelectorAll(`[${CAPTURE_PSEUDO_ATTRIBUTE}]`)].filter(
    (element) => element.hasAttribute(CAPTURE_PSEUDO_ATTRIBUTE),
  )
  if (marked.length === 0) return
  const rules = marked.map((element, index) => {
    const rule = element.getAttribute(CAPTURE_PSEUDO_ATTRIBUTE)
    element.removeAttribute(CAPTURE_PSEUDO_ATTRIBUTE)
    const name = `capture-pseudo-${index}`
    element.classList.add(name)
    return `.${name}${rule}`
  })
  const style = copy.ownerDocument.createElement('style')
  style.textContent = rules.join('\n')
  copy.appendChild(style)
}
