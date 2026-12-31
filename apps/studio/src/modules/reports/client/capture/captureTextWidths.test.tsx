import { describe, expect, it } from 'vitest'
import { applyCaptureTextWidths } from './captureTextWidths'

const copyAt = (devicePixelRatio: number): HTMLElement => {
  const copy = document.createElement('body')
  applyCaptureTextWidths(copy, devicePixelRatio)
  return copy
}

describe('applyCaptureTextWidths', () => {
  it.each([1.25, 0.9, 2])(
    'takes exact letter widths where the page does, at a scale of %s',
    (scale) => {
      expect(copyAt(scale).querySelector('style')?.textContent).toBe(
        '*, *::before, *::after { text-rendering: geometricPrecision !important }',
      )
    },
  )

  it('leaves the letters on whole pixels where the page has them there, at a scale of 1', () => {
    expect(copyAt(1).innerHTML).toBe('')
  })
})
