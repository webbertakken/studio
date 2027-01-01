// Rules: information-architecture.md (Make): the composer's primary pill names the action, the price
// and the wait; a refusal is said in the composer with its recovery. DESIGN.md: state is a word and
// a shape, never colour alone.
import { act, fireEvent, render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { describe, expect, it, vi } from 'vitest'
import { Composer, CopyPill, Pill, StateWord } from './controls'

describe('Pill', () => {
  it('counts a held Enter as one press (information-architecture.md, What a press does)', () => {
    render(<Pill>Accept</Pill>)
    const pill = screen.getByRole('button', { name: 'Accept' })
    expect(fireEvent.keyDown(pill, { key: 'Enter' })).toBe(true)
    expect(fireEvent.keyDown(pill, { key: 'Enter', repeat: true })).toBe(false)
    expect(fireEvent.keyDown(pill, { key: 'Tab', repeat: true })).toBe(true)
  })
})

describe('CopyPill', () => {
  it('says that it copied', async () => {
    const person = userEvent.setup()
    render(<CopyPill text="a secret">Copy secret</CopyPill>)
    await person.click(screen.getByRole('button', { name: 'Copy secret' }))
    expect(await screen.findByRole('button', { name: 'Copied' })).toBeDefined()
    expect(await navigator.clipboard.readText()).toBe('a secret')
  })

  it('offers to copy again once the words are others', async () => {
    const person = userEvent.setup()
    const { rerender } = render(<CopyPill text="the first link">Copy link</CopyPill>)
    await person.click(screen.getByRole('button', { name: 'Copy link' }))
    await screen.findByRole('button', { name: 'Copied' })
    rerender(<CopyPill text="the second link">Copy link</CopyPill>)
    expect(screen.getByRole('button', { name: 'Copy link' })).toBeDefined()
  })

  it('says to copy by hand when the browser refuses', async () => {
    const person = userEvent.setup()
    vi.spyOn(navigator.clipboard, 'writeText').mockRejectedValue(new Error('not allowed'))
    render(<CopyPill text="a secret">Copy</CopyPill>)
    await person.click(screen.getByRole('button', { name: 'Copy' }))
    expect((await screen.findByRole('alert')).textContent).toContain('by hand')
    expect(screen.queryByRole('button', { name: 'Copied' })).toBeNull()
  })
})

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

  it('runs on Ctrl+Enter and on Cmd+Enter, and keeps Enter for a new line', async () => {
    const onSubmit = vi.fn<(prompt: string) => void>()
    render(<Composer placeholder="Say" action="Make" meta="free" onSubmit={onSubmit} />)
    const prompt = screen.getByLabelText('Prompt')
    await userEvent.type(prompt, 'fog{Enter}')
    expect(onSubmit).not.toHaveBeenCalled()
    await userEvent.type(prompt, '{Control>}{Enter}{/Control}')
    await userEvent.type(prompt, '{Meta>}{Enter}{/Meta}')
    expect(onSubmit.mock.calls).toEqual([['fog'], ['fog']])
    fireEvent.keyDown(prompt, { key: 'Enter', ctrlKey: true, repeat: true })
    fireEvent.keyDown(prompt, { key: 'Enter', ctrlKey: true, isComposing: true })
    expect(onSubmit).toHaveBeenCalledTimes(2)
  })

  it('keeps what was written on while the words before it were taken', async () => {
    let answer = (_taken: boolean) => {}
    const onSubmit = () => new Promise<boolean>((resolve) => (answer = resolve))
    render(<Composer placeholder="Say" action="Make" meta="free" onSubmit={onSubmit} />)
    const prompt = screen.getByLabelText<HTMLTextAreaElement>('Prompt')
    await userEvent.type(prompt, 'fog{Control>}{Enter}{/Control}')
    await userEvent.type(prompt, ' and rain')
    await act(async () => answer(true))
    expect(prompt.value).toBe('fog and rain')
    await userEvent.type(prompt, '{Control>}{Enter}{/Control}')
    await act(async () => answer(true))
    expect(prompt.value).toBe('')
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
