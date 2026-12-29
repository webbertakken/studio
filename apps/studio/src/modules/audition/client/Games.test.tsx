// Rules: audition.md, Who may open a game; information-architecture.md, What a press does.
import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { describe, expect, it, vi } from 'vitest'
import type { AuditionClient } from './auditionClient'
import { Games } from './Games'

const AWAY = {
  ok: false,
  status: 0,
  error: { error: 'The studio could not be reached', code: 'unavailable' },
} as const

const board = (add: AuditionClient['add']) =>
  render(
    <Games games={[]} mayAdd client={{ add }} onOpen={vi.fn()} onChanged={vi.fn(async () => {})} />,
  )

const addGame = async () => {
  await userEvent.type(screen.getByLabelText('Add a game'), 'Harbour')
  await userEvent.dblClick(screen.getByRole('button', { name: 'Add' }))
}

describe('Games', () => {
  it('adds a game once however often Add is pressed', async () => {
    const add = vi.fn<AuditionClient['add']>(() => new Promise(() => undefined))
    board(add)
    await addGame()
    expect(add).toHaveBeenCalledOnce()
  })

  it('says why a game was not added, and keeps its name', async () => {
    board(async () => AWAY)
    await addGame()
    expect((await screen.findByRole('alert')).textContent).toBe('The studio could not be reached')
    expect(screen.getByLabelText('Add a game')).toHaveProperty('value', 'Harbour')
  })
})
