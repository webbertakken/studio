// Focus never falls off the page (information-architecture.md, What a press does).
import { act, fireEvent, render, screen } from '@testing-library/react'
import { userEvent } from '@testing-library/user-event'
import { useState } from 'react'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { keepFocus } from './focusKeeper'

/** The keeper hears of a change once the change is made. */
const settled = () => act(() => Promise.resolve())

const pressEnter = async () => {
  await userEvent.keyboard('{Enter}')
  await settled()
}

const focusOn = (name: string) => act(() => screen.getByRole('button', { name }).focus())

const focused = () => document.activeElement

/** A browser gives no focus to an element that is not shown; jsdom does. */
const takesNoFocus = (element: HTMLElement | null) => {
  if (element) element.focus = () => undefined
}

const Rows = ({ names }: { names: ReadonlyArray<string> }) => {
  const [left, setLeft] = useState(names)
  return (
    <section aria-label="Invites">
      <h2>Invites</h2>
      {left.length === 0 ? (
        <p>Nobody is invited.</p>
      ) : (
        <ul>
          {left.map((name) => (
            <li key={name}>
              <a href={`/people/${name}`}>{name}</a>
              <button type="button" onClick={() => setLeft(left.filter((each) => each !== name))}>
                Revoke {name}
              </button>
            </li>
          ))}
        </ul>
      )}
    </section>
  )
}

/** A press that turns its button off until it is answered. */
const Busy = () => {
  const [busy, setBusy] = useState(false)
  return (
    <>
      <button type="button" disabled={busy} onClick={() => setBusy(true)}>
        Save
      </button>
      <button type="button" onClick={() => setBusy(false)}>
        Answer
      </button>
      <input aria-label="Name" />
    </>
  )
}

/** A browser takes the focus from a button that is turned off; jsdom leaves it there. */
const pressSave = async () => {
  focusOn('Save')
  await pressEnter()
  act(() => (focused() as HTMLElement).blur())
  await settled()
}

const answer = async () => {
  act(() => screen.getByRole('button', { name: 'Answer' }).click())
  await settled()
}

describe('focusKeeper', () => {
  let stop: () => void

  beforeEach(() => {
    window.history.replaceState(null, '', '/settings')
    stop = keepFocus(document)
  })

  afterEach(() => stop())

  describe('a button that is off while its press is on its way', () => {
    it('has the focus again once it is on, so Enter tries again', async () => {
      render(<Busy />)
      await pressSave()
      expect(focused()).toBe(document.body)

      await answer()

      expect(focused()).toBe(screen.getByRole('button', { name: 'Save' }))
    })

    it('leaves the focus where the person took it meanwhile', async () => {
      render(<Busy />)
      await pressSave()
      act(() => screen.getByLabelText('Name').focus())

      await answer()

      expect(focused()).toBe(screen.getByLabelText('Name'))
    })
  })

  describe('a row that leaves', () => {
    it('hands the focus to the row that stands there now, never to a button of it', async () => {
      render(<Rows names={['Anna', 'Bo', 'Cleo']} />)
      focusOn('Revoke Bo')

      await pressEnter()

      expect(focused()).toBe(screen.getAllByRole('listitem')[1])
      expect(focused()?.textContent).toContain('Cleo')
    })

    it('hands it to the row before when it was the last', async () => {
      render(<Rows names={['Anna', 'Bo']} />)
      focusOn('Revoke Bo')

      await pressEnter()

      expect(focused()).toBe(screen.getByRole('listitem'))
    })

    it('hands it to the words that take the place of the list', async () => {
      render(<Rows names={['Anna']} />)
      focusOn('Revoke Anna')

      await pressEnter()

      expect(focused()).toBe(screen.getByText('Nobody is invited.'))
    })

    it('takes the row out of the way of a click once the focus moves on', async () => {
      render(<Rows names={['Anna', 'Bo']} />)
      focusOn('Revoke Anna')
      await pressEnter()
      const row = screen.getByRole('listitem')
      expect(row.getAttribute('tabindex')).toBe('-1')

      focusOn('Revoke Bo')

      expect(row.hasAttribute('tabindex')).toBe(false)
    })
  })

  it('hands the focus to the row of a button that gives way to other buttons', async () => {
    const Question = () => {
      const [asked, setAsked] = useState(false)
      return (
        <section aria-label="Fox names">
          <p>Names for a fox</p>
          <span>
            {asked ? (
              <button key="sure" type="button">
                Remove for good
              </button>
            ) : (
              <button key="ask" type="button" onClick={() => setAsked(true)}>
                Remove
              </button>
            )}
          </span>
        </section>
      )
    }
    render(<Question />)
    focusOn('Remove')

    await pressEnter()

    expect(focused()).toBe(screen.getByRole('region', { name: 'Fox names' }))
  })

  it('hands the focus to a form that only a screen reader hears the words of', async () => {
    const Pause = () => {
      const [asked, setAsked] = useState(false)
      return (
        <div>
          <p>The machine is ready.</p>
          {asked ? (
            <form aria-label="Pause">
              <label>
                <span className="visually-hidden">Why it is paused</span>
                <input />
              </label>
            </form>
          ) : (
            <button type="button" onClick={() => setAsked(true)}>
              Pause
            </button>
          )}
        </div>
      )
    }
    render(<Pause />)
    focusOn('Pause')

    await pressEnter()

    expect(focused()).toBe(screen.getByRole('form', { name: 'Pause' }))
  })

  it('passes over a place that is left empty', async () => {
    const Undo = () => {
      const [last, setLast] = useState(true)
      return (
        <div>
          <figure aria-label="The work">
            <img src="fox.png" alt="A copper fox" />
          </figure>
          <output>
            {last ? (
              <button type="button" onClick={() => setLast(false)}>
                Undo
              </button>
            ) : null}
          </output>
          <p className="visually-hidden">Three works wait.</p>
        </div>
      )
    }
    render(<Undo />)
    focusOn('Undo')

    await pressEnter()

    expect(focused()).toBe(screen.getByRole('figure', { name: 'The work' }))
  })

  it('finds the place when what stood before it leaves as well', async () => {
    const { container } = render(<div />)
    const [first, held, last] = ['Anna', 'Bo', 'Cleo'].map((name) => {
      const row = document.createElement('p')
      row.append(name, document.createElement('button'))
      container.append(row)
      return row
    })
    held?.querySelector('button')?.focus()
    await userEvent.keyboard('{Shift}')

    held?.remove()
    first?.remove()
    await settled()

    expect(focused()).toBe(last)
  })

  it('hands the focus from a tab to the chosen one when the tabs are drawn anew', async () => {
    const Tabs = () => {
      const [chosen, setChosen] = useState('Sounds')
      return (
        <header key={chosen}>
          <h2>Harbour Lights</h2>
          {['Sounds', 'Music'].map((name) => (
            <button
              key={name}
              type="button"
              role="tab"
              aria-selected={name === chosen}
              onClick={() => setChosen(name)}
            >
              {name}
            </button>
          ))}
        </header>
      )
    }
    render(<Tabs />)
    act(() => screen.getByRole('tab', { name: 'Music' }).focus())

    await pressEnter()

    expect(focused()).toBe(screen.getByRole('tab', { name: 'Music' }))
    expect(focused()?.hasAttribute('tabindex')).toBe(false)
  })

  it('leaves the focus where the page itself puts it', async () => {
    const Form = () => {
      const [open, setOpen] = useState(false)
      return open ? (
        // oxlint-disable-next-line jsx-a11y/no-autofocus
        <input aria-label="Why" autoFocus />
      ) : (
        <button type="button" onClick={() => setOpen(true)}>
          Reject
        </button>
      )
    }
    render(<Form />)
    focusOn('Reject')

    await pressEnter()

    expect(focused()).toBe(screen.getByLabelText('Why'))
  })

  it('hands the focus to the heading of the page that opens', async () => {
    const Pages = () => {
      const [page, setPage] = useState('Settings')
      const open = () => {
        window.history.pushState(null, '', '/settings/keys')
        setPage('Keys and caps')
      }
      return (
        <main>
          <h1 ref={takesNoFocus}>{page} on a phone</h1>
          <h1>{page}</h1>
          <div>
            {page === 'Settings' ? (
              <button type="button" onClick={open}>
                Keys
              </button>
            ) : (
              <p>Each provider has a cap.</p>
            )}
          </div>
        </main>
      )
    }
    render(<Pages />)
    focusOn('Keys')

    await pressEnter()

    expect(focused()).toBe(screen.getByRole('heading', { name: 'Keys and caps' }))
    expect(
      screen.getByRole('heading', { name: 'Keys and caps on a phone' }).hasAttribute('tabindex'),
    ).toBe(false)
  })

  it('moves nothing after a press with a pointer', async () => {
    render(<Rows names={['Anna', 'Bo']} />)
    const revoke = screen.getByRole('button', { name: 'Revoke Anna' })

    fireEvent.pointerDown(revoke)
    act(() => revoke.focus())
    act(() => revoke.click())
    await settled()

    expect(focused()).toBe(document.body)
  })

  it('never takes back a field that let go of the focus itself', async () => {
    const Line = () => {
      const [saved, setSaved] = useState(false)
      return (
        <>
          <textarea
            aria-label="Line"
            onKeyDown={(event) => {
              if (event.key !== 'Escape') return
              event.currentTarget.blur()
              setSaved(true)
            }}
          />
          {saved ? <p>Saved</p> : null}
        </>
      )
    }
    render(<Line />)
    act(() => screen.getByLabelText('Line').focus())

    await userEvent.keyboard('{Escape}')
    await settled()

    expect(screen.getByText('Saved')).toBeTruthy()
    expect(focused()).toBe(document.body)
  })

  it('stops when it is told to', async () => {
    stop()
    render(<Rows names={['Anna', 'Bo']} />)
    focusOn('Revoke Anna')

    await pressEnter()

    expect(focused()).toBe(document.body)
  })
})
