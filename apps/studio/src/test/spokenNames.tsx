/**
 * The name of a control holds the words that are seen on it (visual-language.md, Accessibility; WCAG 2.5.3): who works
 * by voice presses it by saying what it reads.
 */
const CONTROLS = 'button, a[href], summary, [role="button"], [role="link"], [role="tab"]'
const UNSEEN = '[aria-hidden="true"], .visually-hidden, svg'

/** The words alone, as a voice says them. */
const spoken = (text: string): string =>
  text
    .toLowerCase()
    .replaceAll(/[^\p{L}\p{N}]+/gu, ' ')
    .trim()

const seenOn = (control: Element): string => {
  const texts = document.createTreeWalker(control, NodeFilter.SHOW_TEXT, (text) =>
    text.parentElement?.closest(UNSEEN) ? NodeFilter.FILTER_REJECT : NodeFilter.FILTER_ACCEPT,
  )
  const seen: string[] = []
  while (texts.nextNode()) seen.push(texts.currentNode.textContent ?? '')
  return spoken(seen.join(' '))
}

/** The controls that a voice cannot press by what they read, each as a sentence. */
export const unspeakable = (page: ParentNode): readonly string[] =>
  [...page.querySelectorAll(CONTROLS)].flatMap((control) => {
    const name = control.getAttribute('aria-label')
    if (name === null) return []
    const seen = seenOn(control)
    return ` ${spoken(name)} `.includes(` ${seen} `) || seen === ''
      ? []
      : [`it reads "${seen}" and is named "${name}"`]
  })
