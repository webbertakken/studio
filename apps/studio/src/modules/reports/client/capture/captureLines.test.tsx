import { afterEach, describe, expect, it, vi } from 'vitest'
import { CAPTURE_ONE_LINE_ATTRIBUTE, applyCaptureLines, markCaptureLines } from './captureLines'

/** jsdom lays nothing out: each element answers the line count given for it. */
const linesFrom =
  (lines: Record<string, number>) =>
  (element: Element): number =>
    lines[element.id] ?? 0

describe('markCaptureLines', () => {
  afterEach(() => {
    document.body.innerHTML = ''
  })

  it('marks text that shows on one line, and leaves wrapped and empty elements alone', () => {
    document.body.innerHTML =
      '<h1 id="title">Word Games</h1><p id="rules">A long rule over two lines</p><div id="frame"><span id="hint">Fix first</span></div>'

    const restore = markCaptureLines(document, linesFrom({ title: 1, rules: 2, hint: 1 }))

    expect(document.getElementById('title')!.hasAttribute(CAPTURE_ONE_LINE_ATTRIBUTE)).toBe(true)
    expect(document.getElementById('hint')!.hasAttribute(CAPTURE_ONE_LINE_ATTRIBUTE)).toBe(true)
    expect(document.getElementById('rules')!.hasAttribute(CAPTURE_ONE_LINE_ATTRIBUTE)).toBe(false)
    expect(document.getElementById('frame')!.hasAttribute(CAPTURE_ONE_LINE_ATTRIBUTE)).toBe(false)
    restore()
  })

  it.each([
    ['pre', 'pre'],
    ['pre-wrap', 'pre'],
    ['break-spaces', 'pre'],
    ['pre-line', 'nowrap'],
    ['normal', 'nowrap'],
    ['nowrap', 'nowrap'],
  ])('marks one-line text whose white space is %s to keep it on one line as %s', (shown, kept) => {
    document.body.innerHTML = `<span id="rest" style="white-space: ${shown}"> is drawing</span>`

    const restore = markCaptureLines(document, linesFrom({ rest: 1 }))

    expect(document.getElementById('rest')!.getAttribute(CAPTURE_ONE_LINE_ATTRIBUTE)).toBe(kept)
    restore()
  })

  it('leaves the live page as it was', () => {
    document.body.innerHTML = '<h1 id="title">Word Games</h1>'

    markCaptureLines(document, linesFrom({ title: 1 }))()

    expect(document.body.querySelector(`[${CAPTURE_ONE_LINE_ATTRIBUTE}]`)).toBeNull()
  })
})

type Box = {
  readonly left: number
  readonly top: number
  readonly width: number
  readonly height: number
}

/** jsdom lays nothing out: each element answers the boxes given for it, and each text those of its element's words. */
function layOut(
  boxes: Record<string, ReadonlyArray<Box>>,
  words: Record<string, ReadonlyArray<Box>>,
) {
  const rects = (from: ReadonlyArray<Box> = []) =>
    from.map(({ left, top, width, height }) => DOMRect.fromRect({ x: left, y: top, width, height }))
  for (const element of document.body.querySelectorAll('*')) {
    element.getClientRects = () => rects(boxes[element.id]) as unknown as DOMRectList
  }
  vi.spyOn(document, 'createRange').mockImplementation(() => {
    let text: Node
    return {
      selectNodeContents: (node: Node) => {
        text = node
      },
      getClientRects: () => rects(words[text.parentElement?.id ?? '']),
    } as unknown as Range
  })
}

const at = (left: number, top: number, width: number, height = 16): Box => ({
  left,
  top,
  width,
  height,
})

const kept = (id: string) => document.getElementById(id)!.getAttribute(CAPTURE_ONE_LINE_ATTRIBUTE)

// a reporter's picture broke a pill that stood on one line on his phone.
describe('inline boxes beside each other', () => {
  const RULE =
    '<p id="rule"><b id="who" style="display: inline-block">Nobody picked yet:</b> <span id="what" style="display: inline-block">your pick starts it</span></p>'

  afterEach(() => {
    vi.restoreAllMocks()
    document.body.innerHTML = ''
  })

  it('keeps two boxes that share one line on one line', () => {
    document.body.innerHTML = RULE
    layOut(
      { who: [at(16, 8, 132)], what: [at(152, 8, 113)] },
      { who: [at(16, 8, 132)], what: [at(152, 8, 113)] },
    )

    markCaptureLines(document)

    expect(kept('rule')).toBe('nowrap')
  })

  it('lets boxes that wrap on screen wrap in the copy', () => {
    document.body.innerHTML = RULE
    layOut(
      { who: [at(16, 8, 132)], what: [at(16, 24, 113)] },
      { who: [at(16, 8, 132)], what: [at(16, 24, 113)] },
    )

    markCaptureLines(document)

    expect(kept('rule')).toBeNull()
    expect(kept('who')).toBe('nowrap')
  })

  it('lets text wrap whose inline part stands on the next line', () => {
    document.body.innerHTML = '<p id="rule">Win the round and <b id="what">start the next</b></p>'
    layOut({ what: [at(0, 20, 90)] }, { rule: [at(0, 0, 140)], what: [at(0, 20, 90)] })

    markCaptureLines(document)

    expect(kept('rule')).toBeNull()
  })

  it('reads a tall icon and the text beside it as one line', () => {
    document.body.innerHTML =
      '<p id="rule"><img id="who" alt=""> <span id="what">12 coins</span></p>'
    layOut({ who: [at(0, 0, 40, 40)], what: [at(44, 26, 60)] }, { what: [at(44, 26, 60)] })

    markCaptureLines(document)

    expect(kept('rule')).toBe('nowrap')
  })

  it('leaves a box its own lines inside a line that is kept', () => {
    document.body.innerHTML =
      '<p id="rule">Next: <span id="what" style="display: inline-block">a rule<br>on two lines</span></p>'
    layOut(
      { what: [at(44, 0, 80, 32)] },
      { rule: [at(0, 8, 40)], what: [at(44, 0, 50), at(44, 16, 80)] },
    )

    markCaptureLines(document)

    expect(kept('rule')).toBe('nowrap')
    expect(kept('what')).toBe('normal')
    const copy = document.getElementById('rule')!.cloneNode(true) as HTMLElement
    applyCaptureLines(copy)
    expect(copy.style.whiteSpace).toBe('nowrap')
    expect((copy.querySelector('#what') as HTMLElement).style.whiteSpace).toBe('normal')
  })

  it('counts no box out of the flow, and none of a row of items', () => {
    document.body.innerHTML =
      '<p id="rule"><span id="who" style="position: absolute">1</span><span id="what">Your turn</span></p><div id="row" style="display: flex"><div id="left">a</div><div id="right">b</div></div>'
    layOut(
      { who: [at(0, 0, 10)], what: [at(12, 0, 60)], left: [at(0, 0, 10)], right: [at(12, 0, 10)] },
      {},
    )

    markCaptureLines(document)

    expect(kept('rule')).toBeNull()
    expect(kept('row')).toBeNull()
  })
})

describe('applyCaptureLines', () => {
  it('keeps each marked copy on one line and drops the marks', () => {
    const copy = document.createElement('div')
    copy.innerHTML = `<h1 ${CAPTURE_ONE_LINE_ATTRIBUTE}="nowrap">Word Games</h1><p>Two lines</p>`

    applyCaptureLines(copy)

    const title = copy.querySelector('h1') as HTMLElement
    expect(title.style.whiteSpace).toBe('nowrap')
    expect(title.hasAttribute(CAPTURE_ONE_LINE_ATTRIBUTE)).toBe(false)
    expect((copy.querySelector('p') as HTMLElement).style.whiteSpace).toBe('')
  })

  it('keeps the spaces of text the screen shows with its spaces', () => {
    const copy = document.createElement('div')
    copy.innerHTML = `<span style="white-space: pre" ${CAPTURE_ONE_LINE_ATTRIBUTE}="pre"> is drawing</span>`

    applyCaptureLines(copy)

    expect((copy.querySelector('span') as HTMLElement).style.whiteSpace).toBe('pre')
  })

  it('keeps a marked root on one line', () => {
    const copy = document.createElement('span')
    copy.setAttribute(CAPTURE_ONE_LINE_ATTRIBUTE, 'nowrap')

    applyCaptureLines(copy)

    expect(copy.style.whiteSpace).toBe('nowrap')
  })
})
