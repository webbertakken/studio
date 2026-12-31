import { afterEach, describe, expect, it, vi } from 'vitest'
import {
  CAPTURE_PSEUDO_ATTRIBUTE,
  applyCapturePseudoStyles,
  markCapturePseudoStyles,
} from './capturePseudoStyles'

const TEXT = 'rgb(214, 189, 198)'
const ACCENT = 'rgb(255, 96, 155)'

type Styles = Partial<Record<string, string>>

/** jsdom cascades neither part: each element answers the styles given for it, its marker and its placeholder. */
function stubStyles(styles: Map<Element, { own: Styles; marker?: Styles; placeholder?: Styles }>) {
  const real = window.getComputedStyle.bind(window)
  vi.spyOn(window, 'getComputedStyle').mockImplementation((element, pseudo) => {
    const entry = styles.get(element)
    if (!entry) return real(element, pseudo)
    const own: Styles = { display: 'list-item', ...entry.own }
    const part =
      pseudo === '::marker' ? entry.marker : pseudo === '::placeholder' ? entry.placeholder : {}
    const values: Styles = { ...own, ...part }
    return { getPropertyValue: (name: string) => values[name] ?? '' } as CSSStyleDeclaration
  })
}

describe('markCapturePseudoStyles', () => {
  afterEach(() => {
    document.body.innerHTML = ''
    vi.restoreAllMocks()
  })

  it('marks a list item whose bullet has its own colour', () => {
    document.body.innerHTML = '<ul><li id="update">Settings sit in tabs</li></ul>'
    const item = document.getElementById('update')!
    stubStyles(new Map([[item, { own: { color: TEXT }, marker: { color: ACCENT } }]]))

    const restore = markCapturePseudoStyles(document)

    expect(item.getAttribute(CAPTURE_PSEUDO_ATTRIBUTE)).toBe(`::marker { color: ${ACCENT} }`)
    restore()
  })

  it('carries every marker font property that differs from the item', () => {
    document.body.innerHTML = '<ol><li id="step">Step</li></ol>'
    const item = document.getElementById('step')!
    stubStyles(
      new Map([
        [
          item,
          {
            own: { color: TEXT, 'font-size': '16px', 'font-weight': '400' },
            marker: { 'font-size': '12px', 'font-weight': '700' },
          },
        ],
      ]),
    )

    const restore = markCapturePseudoStyles(document)

    expect(item.getAttribute(CAPTURE_PSEUDO_ATTRIBUTE)).toBe(
      '::marker { font-size: 12px; font-weight: 700 }',
    )
    restore()
  })

  it('handles a bullet that looks like its text: nothing to carry', () => {
    document.body.innerHTML = '<ul><li id="plain">Plain</li></ul>'
    const item = document.getElementById('plain')!
    stubStyles(new Map([[item, { own: { color: TEXT }, marker: { color: TEXT } }]]))

    const restore = markCapturePseudoStyles(document)

    expect(item.hasAttribute(CAPTURE_PSEUDO_ATTRIBUTE)).toBe(false)
    restore()
  })

  it('handles an element that is no list item: its marker is never read', () => {
    document.body.innerHTML = '<p id="text">Text</p>'
    const paragraph = document.getElementById('text')!
    stubStyles(
      new Map([[paragraph, { own: { display: 'block', color: TEXT }, marker: { color: ACCENT } }]]),
    )

    const restore = markCapturePseudoStyles(document)

    expect(paragraph.hasAttribute(CAPTURE_PSEUDO_ATTRIBUTE)).toBe(false)
    restore()
  })

  it('marks a field whose placeholder is greyer than what is typed in it', () => {
    document.body.innerHTML = '<input id="search" placeholder="Search formats"><input id="name">'
    const search = document.getElementById('search')!
    const name = document.getElementById('name')!
    const grey = {
      own: { display: 'inline-block', color: TEXT, '-webkit-text-fill-color': TEXT, opacity: '1' },
      placeholder: { color: 'grey', '-webkit-text-fill-color': 'grey', opacity: '0.7' },
    }
    stubStyles(
      new Map([
        [search, grey],
        [name, grey],
      ]),
    )

    const restore = markCapturePseudoStyles(document)

    expect(search.getAttribute(CAPTURE_PSEUDO_ATTRIBUTE)).toBe(
      '::placeholder { color: grey; -webkit-text-fill-color: grey; opacity: 0.7 }',
    )
    expect(name.hasAttribute(CAPTURE_PSEUDO_ATTRIBUTE)).toBe(false)
    restore()
  })

  it('leaves the live page as it was once restored', () => {
    document.body.innerHTML = '<ul><li id="update">Update</li></ul>'
    const item = document.getElementById('update')!
    stubStyles(new Map([[item, { own: { color: TEXT }, marker: { color: ACCENT } }]]))

    markCapturePseudoStyles(document)()

    expect(item.hasAttribute(CAPTURE_PSEUDO_ATTRIBUTE)).toBe(false)
  })
})

describe('applyCapturePseudoStyles', () => {
  const copyOf = (html: string) => {
    const copy = document.createElement('body')
    copy.innerHTML = html
    return copy
  }

  it('gives each marked element in the copy the rule of its part, and drops the marks', () => {
    const copy = copyOf(
      `<ul><li ${CAPTURE_PSEUDO_ATTRIBUTE}="::marker { color: ${ACCENT} }">One</li>` +
        `<li ${CAPTURE_PSEUDO_ATTRIBUTE}="::marker { font-size: 12px }">Two</li><li>Three</li></ul>`,
    )

    applyCapturePseudoStyles(copy)

    const [one, two, three] = copy.querySelectorAll('li')
    const rules = copy.querySelector('style')!.textContent
    expect(rules).toContain(`.${one!.classList[0]}::marker { color: ${ACCENT} }`)
    expect(rules).toContain(`.${two!.classList[0]}::marker { font-size: 12px }`)
    expect(one!.classList[0]).not.toBe(two!.classList[0])
    expect(three!.classList).toHaveLength(0)
    expect(copy.querySelector(`[${CAPTURE_PSEUDO_ATTRIBUTE}]`)).toBeNull()
  })

  it('keeps the classes a copied bullet already has', () => {
    const copy = copyOf(
      `<ul><li class="own" ${CAPTURE_PSEUDO_ATTRIBUTE}="::marker { color: ${ACCENT} }">One</li></ul>`,
    )

    applyCapturePseudoStyles(copy)

    expect(copy.querySelector('li')!.classList.contains('own')).toBe(true)
  })

  it('handles a copy with no marked bullets: nothing is added', () => {
    const copy = copyOf('<ul><li>One</li></ul>')

    applyCapturePseudoStyles(copy)

    expect(copy.querySelector('style')).toBeNull()
  })

  it('handles a copy that is not an element: nothing happens', () => {
    expect(() => applyCapturePseudoStyles(document.createTextNode('text'))).not.toThrow()
  })
})
