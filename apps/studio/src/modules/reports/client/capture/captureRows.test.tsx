import { afterEach, describe, expect, it } from 'vitest'
import {
  CAPTURE_ONE_ROW_ATTRIBUTE,
  applyCaptureRows,
  isOneWrappingRow,
  markCaptureRows,
} from './captureRows'

type Box = { top: number; bottom: number }

/** jsdom lays nothing out: each element answers the box given for it by id. */
function layOut(boxes: Record<string, Box>): void {
  for (const [id, box] of Object.entries(boxes)) {
    const element = document.getElementById(id)!
    element.getBoundingClientRect = () =>
      ({ ...box, left: 0, right: 10, width: 10, height: box.bottom - box.top }) as DOMRect
  }
}

const chips = (style: string) =>
  `<div id="bar" style="${style}"><label id="all">All</label><label id="reported">Reported</label><label id="other">Not implemented</label></div>`

const WRAPPING_ROW = 'display: flex; flex-wrap: wrap'

describe('isOneWrappingRow', () => {
  afterEach(() => {
    document.body.innerHTML = ''
  })

  it('answers yes for a wrapping row whose items share one row, whatever their heights', () => {
    document.body.innerHTML = chips(WRAPPING_ROW)
    layOut({
      all: { top: 4, bottom: 36 },
      reported: { top: 0, bottom: 40 },
      other: { top: 8, bottom: 32 },
    })

    expect(isOneWrappingRow(document.getElementById('bar')!)).toBe(true)
  })

  it('answers yes for an inline wrapping row and a reversed one', () => {
    for (const style of [
      'display: inline-flex; flex-wrap: wrap',
      'display: flex; flex-direction: row-reverse; flex-wrap: wrap-reverse',
    ]) {
      document.body.innerHTML = chips(style)
      layOut({
        all: { top: 0, bottom: 40 },
        reported: { top: 0, bottom: 40 },
        other: { top: 0, bottom: 40 },
      })

      expect([style, isOneWrappingRow(document.getElementById('bar')!)]).toEqual([style, true])
    }
  })

  it('answers no for a row that already wraps on screen', () => {
    document.body.innerHTML = chips(WRAPPING_ROW)
    layOut({
      all: { top: 0, bottom: 40 },
      reported: { top: 0, bottom: 40 },
      other: { top: 48, bottom: 88 },
    })

    expect(isOneWrappingRow(document.getElementById('bar')!)).toBe(false)
  })

  it('answers no for a row that never wraps, a column, a grid and a lone item', () => {
    for (const style of [
      'display: flex',
      'display: flex; flex-direction: column; flex-wrap: wrap',
      'display: grid',
    ]) {
      document.body.innerHTML = chips(style)
      layOut({
        all: { top: 0, bottom: 40 },
        reported: { top: 0, bottom: 40 },
        other: { top: 0, bottom: 40 },
      })

      expect([style, isOneWrappingRow(document.getElementById('bar')!)]).toEqual([style, false])
    }
    document.body.innerHTML = `<div id="bar" style="${WRAPPING_ROW}"><label id="all">All</label></div>`
    layOut({ all: { top: 0, bottom: 40 } })

    expect(isOneWrappingRow(document.getElementById('bar')!)).toBe(false)
  })

  it('reads only the items in the row: never a hidden, empty or positioned child', () => {
    document.body.innerHTML =
      `<div id="bar" style="${WRAPPING_ROW}"><label id="all">All</label><label id="reported">Reported</label>` +
      '<span id="badge" style="position: absolute">3</span><span id="hidden" style="display: none">x</span><i id="empty"></i></div>'
    layOut({
      all: { top: 0, bottom: 40 },
      reported: { top: 0, bottom: 40 },
      badge: { top: 60, bottom: 80 },
      hidden: { top: 0, bottom: 0 },
      empty: { top: 90, bottom: 90 },
    })

    expect(isOneWrappingRow(document.getElementById('bar')!)).toBe(true)
  })
})

describe('markCaptureRows', () => {
  afterEach(() => {
    document.body.innerHTML = ''
  })

  it('marks each wrapping row that shows on one row, and leaves the live page as it was', () => {
    document.body.innerHTML = `${chips(WRAPPING_ROW)}<div id="wrapped"></div><p id="text">Recently reported</p>`
    const oneRow = (element: Element) => element.id === 'bar'

    const restore = markCaptureRows(document, oneRow)

    expect(document.getElementById('bar')!.hasAttribute(CAPTURE_ONE_ROW_ATTRIBUTE)).toBe(true)
    expect(document.querySelectorAll(`[${CAPTURE_ONE_ROW_ATTRIBUTE}]`)).toHaveLength(1)
    restore()
    expect(document.querySelector(`[${CAPTURE_ONE_ROW_ATTRIBUTE}]`)).toBeNull()
  })
})

describe('applyCaptureRows', () => {
  it('keeps each marked row of the copy on one row and drops the marks', () => {
    const copy = document.createElement('section')
    copy.innerHTML = `<div ${CAPTURE_ONE_ROW_ATTRIBUTE} style="flex-wrap: wrap"></div><div style="flex-wrap: wrap"></div>`

    applyCaptureRows(copy)

    const [kept, wrapping] = copy.querySelectorAll('div') as NodeListOf<HTMLElement>
    expect(kept!.style.flexWrap).toBe('nowrap')
    expect(kept!.style.getPropertyPriority('flex-wrap')).toBe('important')
    expect(kept!.hasAttribute(CAPTURE_ONE_ROW_ATTRIBUTE)).toBe(false)
    expect(wrapping!.style.flexWrap).toBe('wrap')
  })

  it('keeps a marked root on one row', () => {
    const copy = document.createElement('div')
    copy.setAttribute(CAPTURE_ONE_ROW_ATTRIBUTE, '')

    applyCaptureRows(copy)

    expect(copy.style.flexWrap).toBe('nowrap')
  })
})
