import { afterEach, describe, expect, it } from 'vitest'
import { applyCaptureDialog, CAPTURE_DIALOG_ATTRIBUTE, markCaptureDialogs } from './captureDialogs'

describe('an open dialog in the copy of a page', () => {
  afterEach(() => {
    document.body.innerHTML = ''
  })

  it('stands on top of all, the last one highest, and leaves the page unmarked', () => {
    document.body.innerHTML = '<dialog open id="one"></dialog><dialog open id="two"></dialog>'
    const clear = markCaptureDialogs(document, (dialog) => dialog.open)
    const [one, two] = ['one', 'two'].map((id) => {
      const copy = document.querySelector(`#${id}`)!.cloneNode(true) as HTMLElement
      applyCaptureDialog(copy)
      return copy
    })
    expect(Number(two!.style.zIndex)).toBe(Number(one!.style.zIndex) + 1)
    expect(one!.style.boxShadow).toContain('200vmax')
    expect(one!.hasAttribute(CAPTURE_DIALOG_ATTRIBUTE)).toBe(false)

    clear()
    expect(document.querySelector(`[${CAPTURE_DIALOG_ATTRIBUTE}]`)).toBeNull()
  })

  it('leaves a dialog alone that is closed', () => {
    document.body.innerHTML = '<dialog></dialog>'
    markCaptureDialogs(document, (dialog) => dialog.open)
    expect(document.querySelector(`[${CAPTURE_DIALOG_ATTRIBUTE}]`)).toBeNull()
  })
})
