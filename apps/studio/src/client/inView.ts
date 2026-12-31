/**
 * What a page shows, told to whoever reads its HTML (docs/specs/012-reports/reports.md, What goes along): a row or a card
 * names the thing it is of, and a report names those that were on the screen.
 */

export type ShownThing = 'Job' | 'Machine' | 'Moment' | 'Model' | 'Asset' | 'Run' | 'Song'

const ATTRIBUTE = 'data-in-view'

/** The attribute for the element that shows `id`. */
export const inView = (kind: ShownThing, id: string) => ({ [ATTRIBUTE]: `${kind} ${id}` })

const isOnScreen = (element: Element): boolean => {
  const { top, bottom, left, right } = element.getBoundingClientRect()
  return bottom > 0 && right > 0 && top < innerHeight && left < innerWidth
}

/** The things that stand on the screen now, by what they are. */
export const thingsInView = (
  page: Document,
  isSeen: (element: Element) => boolean = isOnScreen,
): ReadonlyMap<string, readonly string[]> => {
  const things = new Map<string, string[]>()
  for (const element of page.querySelectorAll(`[${ATTRIBUTE}]`)) {
    if (!isSeen(element)) continue
    const told = element.getAttribute(ATTRIBUTE) ?? ''
    const [kind, id] = [told.slice(0, told.indexOf(' ')), told.slice(told.indexOf(' ') + 1)]
    const ids = things.get(kind) ?? []
    if (!ids.includes(id)) things.set(kind, [...ids, id])
  }
  return things
}
