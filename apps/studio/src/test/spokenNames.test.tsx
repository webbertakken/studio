import { render } from '@testing-library/react'
import type { ReactNode } from 'react'
import { describe, expect, it } from 'vitest'
import { unspeakable } from './spokenNames'

const found = (control: ReactNode) => {
  const { container, unmount } = render(control)
  const sentences = unspeakable(container)
  // What is wrong on purpose is gone before every page is asked.
  unmount()
  return sentences
}

describe('the names of controls', () => {
  it('tells a name that leaves out what the control reads', () => {
    expect(found(<button aria-label="Keep Low Tide">Kept</button>)).toEqual([
      'it reads "kept" and is named "Keep Low Tide"',
    ])
  })

  it('takes a name that says more than the control reads', () => {
    expect(found(<button aria-label="Kept 2nd: Low Tide">Kept (2nd)</button>)).toEqual([])
  })

  it('takes no part of a word for the word', () => {
    expect(found(<button aria-label="Saved to the library">Save</button>)).toHaveLength(1)
  })

  it('joins the words of parts that stand beside each other', () => {
    expect(
      found(
        <a href="/" aria-label="Hear new: a dry one">
          <b>New</b>
          <span>a dry one</span>
        </a>,
      ),
    ).toEqual([])
  })

  it('passes over what nobody sees, and a control that names itself', () => {
    expect(
      found(
        <>
          <button aria-label="Play Low Tide">
            <svg>
              <title>triangle</title>
            </svg>
            <kbd aria-hidden>1</kbd>
            <span className="visually-hidden">by key</span>
          </button>
          <button>Keep</button>
        </>,
      ),
    ).toEqual([])
  })
})
