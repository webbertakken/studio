import { afterEach, describe, expect, it, vi } from 'vitest'
import {
  CAPTURE_SHIFT_ATTRIBUTE,
  applyCaptureShift,
  markCaptureShifts,
  viewportOf,
} from './captureLayout'

/** jsdom has no layout: each element reports the box its current `position` would give it. */
function stubBoxes(boxes: Map<Element, { static: DOMRectInit; current: DOMRectInit }>) {
  vi.spyOn(Element.prototype, 'getBoundingClientRect').mockImplementation(function (this: Element) {
    const box = boxes.get(this)
    const isStatic = (this as HTMLElement).style.position === 'static'
    return DOMRect.fromRect(box ? (isStatic ? box.static : box.current) : {})
  })
}

const scrollWindowTo = (x: number, y: number) => {
  vi.spyOn(window, 'scrollX', 'get').mockReturnValue(x)
  vi.spyOn(window, 'scrollY', 'get').mockReturnValue(y)
}

describe('viewportOf', () => {
  it('is the layout viewport the reader sees, not the body', () => {
    const root = { clientWidth: 1437, clientHeight: 1055 }
    expect(viewportOf(root, { innerWidth: 1450, innerHeight: 1060 })).toEqual({
      width: 1437,
      height: 1055,
    })
  })

  it('falls back to the window when the root element reports no size', () => {
    expect(
      viewportOf({ clientWidth: 0, clientHeight: 0 }, { innerWidth: 390, innerHeight: 844 }),
    ).toEqual({ width: 390, height: 844 })
  })
})

describe('markCaptureShifts', () => {
  afterEach(() => {
    document.body.innerHTML = ''
    vi.restoreAllMocks()
  })

  it('handles a scrolled window: the page moves up by the scroll, fixed layers stay', () => {
    document.body.innerHTML =
      '<main id="page">Page</main><div id="toaster" style="position: fixed">Toast</div>'
    scrollWindowTo(0, 900)

    const restore = markCaptureShifts(document)

    expect(document.getElementById('page')!.getAttribute(CAPTURE_SHIFT_ATTRIBUTE)).toBe('0,-900')
    expect(document.getElementById('toaster')!.hasAttribute(CAPTURE_SHIFT_ATTRIBUTE)).toBe(false)
    restore()
  })

  it('keeps a fixed bar inside a scrolled page where it is on screen', () => {
    document.body.innerHTML =
      '<div id="page"><nav id="bar" style="position: fixed"><b id="in" style="position: fixed"></b></nav></div>'
    const [page, bar] = ['page', 'bar'].map((id) => document.getElementById(id)!)
    stubBoxes(
      new Map([
        [page!, { static: {}, current: { x: 0, y: -900, width: 390, height: 4000 } }],
        [bar!, { static: {}, current: { x: 0, y: 780, width: 390, height: 64 } }],
      ]),
    )
    scrollWindowTo(0, 900)

    const restore = markCaptureShifts(document)

    expect(bar!.getAttribute(CAPTURE_SHIFT_ATTRIBUTE)).toBe('0,900')
    // The bar moves as well, so it is what holds the one inside it.
    expect(document.getElementById('in')!.getAttribute(CAPTURE_SHIFT_ATTRIBUTE)).toBe('0,-780')
    restore()
  })

  it('handles an unscrolled window: nothing moves', () => {
    document.body.innerHTML = '<main id="page">Page</main>'

    const restore = markCaptureShifts(document)

    expect(document.getElementById('page')!.hasAttribute(CAPTURE_SHIFT_ATTRIBUTE)).toBe(false)
    restore()
  })

  it('handles a stuck sticky header: it keeps the place it is stuck at', () => {
    document.body.innerHTML =
      '<div id="scroller"><header id="header" style="position: sticky; top: 0">Top</header></div>'
    const header = document.getElementById('header')!
    // Scrolled 600 down its container, the header would sit at -600 unstuck; it is stuck at 0.
    stubBoxes(new Map([[header, { static: { x: 0, y: -600 }, current: { x: 0, y: 0 } }]]))

    const restore = markCaptureShifts(document)

    expect(header.getAttribute(CAPTURE_SHIFT_ATTRIBUTE)).toBe('0,600')
    expect(header.style.position).toBe('sticky')
    restore()
  })

  it('handles a sticky element that is not stuck: nothing moves', () => {
    document.body.innerHTML = '<header id="header" style="position: sticky; top: 0">Top</header>'
    const header = document.getElementById('header')!
    stubBoxes(new Map([[header, { static: { x: 0, y: 40 }, current: { x: 0, y: 40 } }]]))

    const restore = markCaptureShifts(document)

    expect(header.hasAttribute(CAPTURE_SHIFT_ATTRIBUTE)).toBe(false)
    restore()
  })

  it('adds both shifts on a sticky child of the body in a scrolled window', () => {
    document.body.innerHTML = '<header id="header" style="position: sticky; top: 0">Top</header>'
    const header = document.getElementById('header')!
    scrollWindowTo(0, 900)
    stubBoxes(new Map([[header, { static: { x: 0, y: -900 }, current: { x: 0, y: 0 } }]]))

    const restore = markCaptureShifts(document)

    // Up with the page by 900, back down by the 900 it is stuck: where the reader sees it.
    expect(header.hasAttribute(CAPTURE_SHIFT_ATTRIBUTE)).toBe(false)
    restore()
  })

  it('leaves the page as it found it once the capture is done', () => {
    document.body.innerHTML =
      '<main id="page">Page</main><header id="header" style="position: sticky">Top</header>'
    const header = document.getElementById('header')!
    scrollWindowTo(0, 300)
    stubBoxes(new Map([[header, { static: { x: 0, y: 0 }, current: { x: 0, y: 100 } }]]))

    markCaptureShifts(document)()

    expect(document.querySelector(`[${CAPTURE_SHIFT_ATTRIBUTE}]`)).toBeNull()
  })
})

describe('applyCaptureShift', () => {
  it('moves a copied element by its shift, after its own transform, and drops the mark', () => {
    const copy = document.createElement('div')
    copy.style.transform = 'scale(2)'
    copy.setAttribute(CAPTURE_SHIFT_ATTRIBUTE, '0,600')

    applyCaptureShift(copy)

    expect(copy.style.transform).toBe('translate(0px, 600px) scale(2)')
    expect(copy.hasAttribute(CAPTURE_SHIFT_ATTRIBUTE)).toBe(false)
  })

  it('leaves an unmarked copy and a text node alone', () => {
    const copy = document.createElement('div')
    applyCaptureShift(copy)
    applyCaptureShift(document.createTextNode('text'))
    expect(copy.style.transform).toBe('')
  })
})
