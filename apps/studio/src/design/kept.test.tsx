// Rules: information-architecture.md (Make): what is typed stays until the member signs out.
import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { act } from 'react'
import { describe, expect, it } from 'vitest'
import { forgetKeptValues, keptValue, useKept } from './kept'

const words = keptValue('')

const Field = ({ name }: { name: string }) => {
  const [value, setValue] = useKept(words)
  return (
    <input aria-label={name} value={value} onChange={(event) => setValue(event.target.value)} />
  )
}

const valueOf = (name: string) => screen.getByLabelText<HTMLInputElement>(name).value

describe('a kept value', () => {
  it('is there again when its screen comes back, and the same wherever it is shown', async () => {
    const { unmount } = render(<Field name="one" />)
    await userEvent.type(screen.getByLabelText('one'), 'a harbour')
    unmount()
    render(
      <>
        <Field name="one" />
        <Field name="two" />
      </>,
    )
    await userEvent.type(screen.getByLabelText('two'), ' at dusk')
    expect(valueOf('one')).toBe('a harbour at dusk')
  })

  it('is forgotten for whoever signs in next', async () => {
    render(<Field name="one" />)
    await userEvent.type(screen.getByLabelText('one'), 'a harbour')
    act(() => forgetKeptValues())
    expect(valueOf('one')).toBe('')
  })
})
