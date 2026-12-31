import { afterEach, describe, expect, it, vi } from 'vitest'
import { stringContaining } from '../../../../shared/kernel/testing'
import {
  applyCaptureScrollbars,
  CAPTURE_SCROLLBARS_ATTRIBUTE,
  markCaptureScrollbars,
} from './captureScrollbars'

type Layout = Partial<
  Record<
    | 'offsetWidth'
    | 'offsetHeight'
    | 'clientWidth'
    | 'clientHeight'
    | 'scrollWidth'
    | 'scrollHeight'
    | 'scrollLeft'
    | 'scrollTop',
    number
  >
>

/** jsdom has no layout: a panel of the page with the sizes a browser would measure on it. */
function panel(style: string, layout: Layout): HTMLElement {
  const element = document.createElement('section')
  element.style.cssText = style
  for (const [name, value] of Object.entries(layout))
    Object.defineProperty(element, name, { configurable: true, value })
  document.body.append(element)
  return element
}

/** 200 x 100 inside its 1 px border, all of it filled: nothing to scroll. */
const PANEL_WIDTH = 200
const FITS: Layout = {
  offsetWidth: 202,
  offsetHeight: 102,
  clientWidth: 200,
  clientHeight: 100,
  scrollWidth: 200,
  scrollHeight: 100,
  scrollLeft: 0,
  scrollTop: 0,
}
/** The same panel over 400 px of lines, a bar of 10 px down its side, scrolled a third of the way. */
const SCROLLED_DOWN: Layout = {
  ...FITS,
  clientWidth: 190,
  scrollWidth: 190,
  scrollHeight: 400,
  scrollTop: 100,
}
const PANEL = 'overflow: auto; border: 1px solid'

/** The scrollbar's own parts, which jsdom knows nothing of. */
function styleBars(parts: Readonly<Record<string, Partial<CSSStyleDeclaration>>>): void {
  const real = window.getComputedStyle.bind(window)
  vi.spyOn(window, 'getComputedStyle').mockImplementation((element, part) =>
    part ? ((parts[part] ?? {}) as CSSStyleDeclaration) : real(element),
  )
}

/** The page's copy with every bar applied, as the capture draws it: the rules its bars share, then each bar's own. */
function copyOfPage(): { panel: HTMLElement; shared: string[]; rules: string[] } {
  const unmark = markCaptureScrollbars(document)
  const copy = document.body.cloneNode(true) as HTMLElement
  unmark()
  applyCaptureScrollbars(copy)
  const rules = copy.querySelector('style')?.textContent.split('\n') ?? []
  return { panel: copy.querySelector('section')!, shared: rules.slice(0, 2), rules: rules.slice(2) }
}

describe('the scrollbars of a capture', () => {
  afterEach(() => {
    document.body.innerHTML = ''
    vi.restoreAllMocks()
  })

  it('gives a panel that fits no bar, however wide its text comes out in the copy', () => {
    styleBars({})
    panel(PANEL, FITS)

    const copy = copyOfPage()

    expect(copy.panel.style.overflowX).toBe('hidden')
    expect(copy.panel.style.overflowY).toBe('hidden')
    expect([...copy.shared, ...copy.rules]).toEqual([])
  })

  it('draws no bar in the room that a panel keeps free for one', () => {
    styleBars({})
    panel(PANEL, { ...FITS, clientWidth: PANEL_WIDTH - 15 })

    expect(copyOfPage().panel.style.overflowY).toBe('hidden')
  })

  it('keeps the bar a panel shows, its thumb as long and as far down as on screen', () => {
    styleBars({ '::-webkit-scrollbar-thumb': { minHeight: '0px' } })
    panel(PANEL, SCROLLED_DOWN)

    const copy = copyOfPage()

    expect(copy.panel.style.overflowX).toBe('hidden')
    expect(copy.panel.style.overflowY).toBe('scroll')
    // 100 px of track, a quarter of the lines in view: 25 px of thumb, a third along the 75 px that are left.
    expect(copy.rules).toEqual([
      `.${copy.panel.classList[0]}::-webkit-scrollbar-track:vertical { margin-top: 25.00px; margin-bottom: 50.00px }`,
      `.${copy.panel.classList[0]}::-webkit-scrollbar-thumb:vertical { min-height: 25.00px }`,
    ])
  })

  it('counts the ends the track keeps free and the shortest thumb', () => {
    styleBars({
      '::-webkit-scrollbar-thumb': { minHeight: '40px' },
      '::-webkit-scrollbar-track': { marginTop: '4px', marginBottom: '6px' },
    })
    panel(PANEL, { ...SCROLLED_DOWN, scrollTop: 300 })

    // 90 px of track at its end: 4 + 50 before the thumb of 40, and the 6 px it keeps free after it.
    expect(copyOfPage().rules).toEqual([
      stringContaining('margin-top: 54.00px; margin-bottom: 6.00px'),
      stringContaining('min-height: 40.00px'),
    ])
  })

  it('draws no arrow button, and the edge of a thumb that a screen at 1.25 reads as 1.6 px', () => {
    styleBars({ '::-webkit-scrollbar-thumb': { borderLeftWidth: '1.6px' } })
    panel(PANEL, SCROLLED_DOWN)

    const { panel: scroller, shared } = copyOfPage()

    expect(shared).toEqual([
      `.${scroller.classList[0]}::-webkit-scrollbar-button { display: none }`,
      `.${scroller.classList[0]}::-webkit-scrollbar-thumb { border-width: 2px }`,
    ])
  })

  it('keeps the bar of a panel that scrolls sideways', () => {
    styleBars({})
    panel(PANEL, { ...FITS, clientHeight: 90, scrollHeight: 90, scrollWidth: 400, scrollLeft: 200 })

    const copy = copyOfPage()

    expect(copy.panel.style.overflowX).toBe('scroll')
    expect(copy.panel.style.overflowY).toBe('hidden')
    expect(copy.rules).toEqual([
      stringContaining(
        '::-webkit-scrollbar-track:horizontal { margin-left: 100.00px; margin-right: 0.00px }',
      ),
      stringContaining('::-webkit-scrollbar-thumb:horizontal { min-width: 100.00px }'),
    ])
  })

  it('fills the track of a bar that has nothing to scroll', () => {
    styleBars({})
    panel('overflow-y: scroll; border: 1px solid', { ...FITS, clientWidth: 190, scrollWidth: 190 })

    expect(copyOfPage().rules).toEqual([
      stringContaining('margin-top: 0.00px; margin-bottom: 0.00px'),
      stringContaining('min-height: 100.00px'),
    ])
  })

  it('leaves a box that never scrolls alone, and the live page as it was', () => {
    styleBars({})
    const box = panel('overflow: hidden', FITS)
    const scroller = panel(PANEL, FITS)

    const unmark = markCaptureScrollbars(document)
    expect(box.hasAttribute(CAPTURE_SCROLLBARS_ATTRIBUTE)).toBe(false)
    expect(scroller.hasAttribute(CAPTURE_SCROLLBARS_ATTRIBUTE)).toBe(true)
    unmark()

    expect(scroller.outerHTML).toBe(`<section style="${scroller.style.cssText}"></section>`)
    expect(copyOfPage().panel.style.overflow).toBe('hidden')
  })
})
