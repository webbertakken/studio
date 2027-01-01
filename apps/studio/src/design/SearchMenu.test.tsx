// Rules: DESIGN.md (Search menu): opened by a press or its key, searched as it is typed, walked by the arrows.
import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { SearchMenu } from './SearchMenu'

const named = (name: string) => ({ id: name.toLowerCase().replaceAll(' ', '-'), name })

const show = (choices = ['Chess', 'Checkers', 'Find the Differences'].map(named)) => {
  const onPick = vi.fn()
  render(
    <>
      <input aria-label="Elsewhere" />
      <SearchMenu
        label="Find a game"
        current="All games"
        choices={choices}
        others={{ title: 'Nothing to make yet', choices: [named('Old Mill')] }}
        none="No game by that name"
        onPick={onPick}
      />
    </>,
  )
  return onPick
}

const options = () => screen.queryAllByRole('option').map((option) => option.textContent)
const field = () => screen.getByRole<HTMLInputElement>('combobox', { name: 'Find a game' })
const trigger = () => screen.getByRole('button', { name: /^Find a game/ })

// jsdom lays nothing out, so nothing scrolls there.
beforeEach(() => (Element.prototype.scrollIntoView = vi.fn()))

describe('SearchMenu', () => {
  it('opens on its key with the focus in its field, and is picked from without a pointer', async () => {
    const onPick = show()
    await userEvent.keyboard('/')
    expect(document.activeElement).toBe(field())
    expect(field().value).toBe('')
    expect(options()).toEqual(['Chess', 'Checkers', 'Find the Differences'])

    await userEvent.keyboard('che{ArrowDown}{Enter}')
    expect(onPick).toHaveBeenCalledWith('checkers')
    expect(screen.queryByRole('combobox')).toBeNull()
    expect(document.activeElement).toBe(trigger())
  })

  it('leaves its key to whoever is typing', async () => {
    show()
    await userEvent.type(screen.getByLabelText('Elsewhere'), 'a/b')
    expect(screen.queryByRole('combobox')).toBeNull()
  })

  it('walks round the list, and tells which one it is at', async () => {
    show()
    await userEvent.click(trigger())
    const at = () => document.getElementById(field().getAttribute('aria-activedescendant') ?? '')
    expect(at()?.textContent).toBe('Chess')
    await userEvent.keyboard('{ArrowUp}')
    expect(at()?.textContent).toBe('Find the Differences')
    await userEvent.keyboard('{ArrowDown}')
    expect(at()?.textContent).toBe('Chess')
  })

  it('marks the letters that were meant', async () => {
    show()
    await userEvent.click(trigger())
    await userEvent.keyboard('ftd')
    expect(options()).toEqual(['Find the Differences'])
    expect([...document.querySelectorAll('mark')].map((mark) => mark.textContent)).toEqual([
      'F',
      't',
      'D',
    ])
  })

  it('keeps the others out of sight until they are typed, or when there is nothing else', async () => {
    show()
    await userEvent.click(trigger())
    expect(options()).not.toContain('Old Mill')
    await userEvent.keyboard('mill')
    expect(options()).toEqual(['Old Mill'])
    document.body.innerHTML = ''
    show([])
    await userEvent.click(trigger())
    expect(options()).toEqual(['Old Mill'])
  })

  it('says when nothing fits, and Enter then picks nothing', async () => {
    const onPick = show()
    await userEvent.click(trigger())
    await userEvent.keyboard('zzz{Enter}')
    expect(screen.getByText('No game by that name')).toBeDefined()
    expect(onPick).not.toHaveBeenCalled()
  })

  it('closes by Escape, by a press beside it, and as the focus goes on', async () => {
    show()
    await userEvent.click(trigger())
    await userEvent.keyboard('{Escape}')
    expect(screen.queryByRole('combobox')).toBeNull()
    expect(document.activeElement).toBe(trigger())

    await userEvent.click(trigger())
    await userEvent.click(document.body)
    expect(screen.queryByRole('combobox')).toBeNull()

    await userEvent.click(trigger())
    await userEvent.tab({ shift: true })
    await userEvent.tab({ shift: true })
    expect(screen.queryByRole('combobox')).toBeNull()
  })
})
