// Rules: information-architecture.md (Library): a picture without a small version shows whole, and its tile gives one.
import { fireEvent, render } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import { FacePicture } from './assets'

const shown = (item: Parameters<typeof FacePicture>[0]['item']) => {
  const small = { offer: vi.fn(async () => {}) }
  const { container } = render(
    <FacePicture item={item} face="/faces/a" width={1184} height={880} small={small} />,
  )
  const image = container.querySelector('img')
  if (!image) throw new Error('no picture')
  fireEvent.load(image)
  return { image, small }
}

describe('FacePicture', () => {
  it('shows a picture without a small version whole, and offers it once it has loaded', () => {
    const { image, small } = shown({ id: 'picture.a', kind: 'picture', wantsPoster: true })
    expect(image.getAttribute('src')).toBe('/faces/a')
    expect(small.offer).toHaveBeenCalledExactlyOnceWith('picture.a', image)
  })

  it('offers neither a picture that has its small version nor what a 3D model was made from', () => {
    const kept = shown({ id: 'picture.a', kind: 'picture', wantsPoster: false })
    const model = shown({ id: 'model.m', kind: 'model', wantsPoster: true })
    expect(kept.small.offer).not.toHaveBeenCalled()
    expect(model.small.offer).not.toHaveBeenCalled()
  })
})
