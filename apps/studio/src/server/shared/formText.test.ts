import { describe, expect, it } from 'vitest'
import { formText } from './formText'

describe('formText', () => {
  it('reads a text field', () => {
    const form = new FormData()
    form.set('ext', 'png')
    expect(formText(form, 'ext')).toBe('png')
  })

  it('is null for a field that is absent or a file', () => {
    const form = new FormData()
    form.set('image', new Blob(['x']), 'image.png')
    expect(formText(form, 'ext')).toBeNull()
    expect(formText(form, 'image')).toBeNull()
  })
})
