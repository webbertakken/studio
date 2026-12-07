// Rules: information-architecture.md (Make): the composer's primary pill names the action, the price
// and the wait; a refusal is said in the composer with its recovery. DESIGN.md: state is a word and
// a shape, never colour alone.
import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { describe, expect, it, vi } from 'vitest'
import { Composer, StateWord } from './controls'

describe('Composer', () => {
  it('names the action, the price and the wait in its primary pill', () => {
    render(
      <Composer
        placeholder="Say what to change"
        action="Make version 6"
        meta="free · ~20 s"
        onSubmit={vi.fn<(prompt: string) => void>()}
      />,
    )
    expect(screen.getByRole('button', { name: 'Make version 6 free · ~20 s' })).toBeDefined()
  })

  it('hands on the trimmed prompt', async () => {
    const onSubmit = vi.fn<(prompt: string) => void>()
    render(
      <Composer placeholder="Say what to change" action="Make" meta="free" onSubmit={onSubmit} />,
    )
    await userEvent.type(screen.getByLabelText('Prompt'), '  a misty harbour  ')
    await userEvent.click(screen.getByRole('button', { name: /Make/ }))
    expect(onSubmit).toHaveBeenCalledWith('a misty harbour')
  })

  it('keeps the primary pill disabled until there is a prompt', () => {
    render(
      <Composer
        placeholder="Say what to change"
        action="Make"
        meta="free"
        onSubmit={vi.fn<(prompt: string) => void>()}
      />,
    )
    expect(screen.getByRole('button', { name: /Make/ }).hasAttribute('disabled')).toBe(true)
  })

  it('says a refusal inside the composer, tied to the prompt, with its recovery', () => {
    render(
      <Composer
        placeholder="Say what to change"
        action="Make"
        meta="free"
        refusal={{
          message: 'No machine can run this now.',
          recovery: <a href="/machines">Machines</a>,
        }}
        onSubmit={vi.fn<(prompt: string) => void>()}
      />,
    )
    const status = screen.getByRole('status')
    expect(status.textContent).toContain('No machine can run this now.')
    expect(screen.getByRole('link', { name: 'Machines' })).toBeDefined()
    expect(screen.getByLabelText('Prompt').getAttribute('aria-describedby')).toBe(status.id)
  })
})

describe('StateWord', () => {
  it('pairs each state with a word and a shape', () => {
    const { container } = render(<StateWord state="failed" />)
    expect(container.textContent).toBe('Failed')
    expect(container.querySelector('.state-mark')).not.toBeNull()
  })
})
