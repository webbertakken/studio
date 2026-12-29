// Focus never falls off the page (information-architecture.md, What a press does). A browser drops the focus once its
// element leaves the page or is turned off: Enter then does nothing, and a screen reader loses its place. The keeper
// hands it to what stands there now, for whoever moves by keyboard; a pointer has its own place.

/** Where an element stood: in `parent`, behind `before`. */
type Gap = { readonly parent: Node; readonly before: Node | null }

type Held = { readonly element: HTMLElement; readonly path: string }

const LINKS = 'a[href], [role="link"]'
const CONTROLS = 'button, input, select, textarea, summary, [role="button"]'
const TAB = '[role="tab"]'
const HIDDEN = '[hidden], .visually-hidden'
const PICTURES = 'img, video, canvas'

const isOff = (element: Element) => element.matches(':disabled')

const isEmpty = (element: Element) =>
  element.matches(HIDDEN) ||
  (element.textContent.trim() === '' && element.querySelector(PICTURES) === null)

/** Whether it has words or a picture beside its controls; the words of a link are its own. */
const saysSomething = (element: Element): boolean =>
  !element.matches(CONTROLS) &&
  [...element.childNodes].some((child) =>
    child instanceof HTMLElement
      ? child.matches(PICTURES) || saysSomething(child)
      : child instanceof Text && child.data.trim() !== '',
  )

/** The gap that the changes left where `element` stood, or none when it is still there. */
const gapOf = (element: Node, changes: ReadonlyArray<MutationRecord>): Gap | null => {
  let gone = element
  let gap: Gap | null = null
  for (const { removedNodes, target, previousSibling } of changes)
    for (const removed of removedNodes)
      if (removed.contains(gone)) {
        gap = { parent: target, before: previousSibling }
        gone = target
      } else if (gap && removed === gap.before)
        gap = { parent: gap.parent, before: previousSibling }
  return gap
}

const elementBehind = ({ parent, before }: Gap) => {
  let next = before ? before.nextSibling : parent.firstChild
  while (next && !(next instanceof HTMLElement)) next = next.nextSibling
  return next
}

const elementAt = ({ before }: Gap) => {
  let last = before
  while (last && !(last instanceof HTMLElement)) last = last.previousSibling
  return last
}

/** The element itself, or for controls alone what they belong to: a second Enter must press nothing unasked. */
const placeOf = (element: HTMLElement | null): HTMLElement | null =>
  element === null || (!element.matches(`${LINKS}, ${HIDDEN}`) && saysSomething(element))
    ? element
    : placeOf(element.parentElement)

/** What stands at the gap now: the element behind it, the one before it, or what they are in, and so on outwards. */
const placeAt = (gap: Gap, page: HTMLElement): HTMLElement | null => {
  const { parent } = gap
  if (!(parent instanceof HTMLElement) || parent === page || !page.contains(parent)) return null
  const standing = [elementBehind(gap), elementAt(gap), parent].find(
    (each) => each && !isEmpty(each),
  )
  if (standing) return placeOf(standing)
  return parent.parentNode
    ? placeAt({ parent: parent.parentNode, before: parent.previousSibling }, page)
    : null
}

/** Focuses the place, and answers whether it took the focus: one that is not shown takes none. */
const take = (place: HTMLElement): boolean => {
  const isLent = place.tabIndex < 0 && !place.hasAttribute('tabindex')
  if (isLent) place.tabIndex = -1
  place.focus({ preventScroll: true })
  const took = place.ownerDocument.activeElement === place
  if (isLent) {
    const giveBack = () => place.removeAttribute('tabindex')
    // Left there, a click on the words of the place would focus it.
    if (took) place.addEventListener('blur', giveBack, { once: true })
    else giveBack()
  }
  return took
}

/** Keeps the focus of `page` on the page; answers how to stop. */
export const keepFocus = (page: Document): (() => void) => {
  let held: Held | null = null
  const isLost = () => page.activeElement === null || page.activeElement === page.body

  const observer = new MutationObserver((changes) => {
    if (!held || !isLost()) return
    const { element, path } = held
    if (element.isConnected) {
      if (!isOff(element)) element.focus({ preventScroll: true })
      return
    }
    const gap = gapOf(element, changes)
    const place = path === page.location.pathname && gap ? placeAt(gap, page.body) : null
    // Tabs that are drawn anew by the press: the chosen one is the one that was pressed.
    const tab = element.matches(TAB)
      ? place?.querySelector<HTMLElement>(`${TAB}[aria-selected="true"]`)
      : null
    if (place && take(tab ?? place)) return
    ;[...page.querySelectorAll('h1')].some(take)
  })

  const onFocus = ({ target }: FocusEvent) => {
    held = target instanceof HTMLElement ? { element: target, path: page.location.pathname } : null
  }
  /** An element that is still there and on let go of the focus itself. */
  const onBlur = ({ target }: FocusEvent) =>
    queueMicrotask(() => {
      if (!held || held.element !== target) return
      if (held.element.isConnected && !isOff(held.element) && isLost()) held = null
    })
  const onKey = () =>
    observer.observe(page.body, {
      childList: true,
      subtree: true,
      attributes: true,
      attributeFilter: ['disabled'],
    })
  const onPointer = () => observer.disconnect()

  const listening = new AbortController()
  const options = { capture: true, signal: listening.signal }
  page.addEventListener('focusin', onFocus, options)
  page.addEventListener('focusout', onBlur, options)
  page.addEventListener('keydown', onKey, options)
  page.addEventListener('pointerdown', onPointer, options)
  return () => {
    listening.abort()
    observer.disconnect()
  }
}
