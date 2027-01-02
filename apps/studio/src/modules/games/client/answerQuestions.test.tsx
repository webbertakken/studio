// Rules: docs/specs/011-games/games.md, Questions: an answer goes on by itself, and nothing that was said is lost.
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { beforeAll, describe, expect, it, vi } from 'vitest'
import type { Answered, Item, Word } from '../../../shared/games/gamesApi'
import { allowModalDialogs } from '../../../test/modalDialogs'
import { AnswerQuestions } from './AnswerQuestions'
import type { GamesClient } from './gamesClient'

const AT = '2030-01-02T10:00:00.000Z'

const word = (yes: boolean, id = 'w1'): Word => ({
  id,
  kind: 'answer',
  stop: 'card',
  place: null,
  take: null,
  words: yes ? 'Hang it' : 'Leave it',
  rating: null,
  yes,
  reach: 'item',
  by: 'Ada',
  mine: true,
  byAgent: false,
  at: AT,
  state: 'plays',
  heldBy: null,
  says: null,
  endedAt: AT,
})

const card = (id: string, said: Word[] = []): Item => ({
  id,
  line: 'postcards',
  name: `Card ${id}`,
  at: AT,
  said,
  results: [
    {
      stop: 'card',
      pictures: [{ file: `${id}.webp`, alt: `What ${id} shows` }],
      asks: { words: 'Hang this one up?', yes: 'Hang it', no: 'Leave it' },
    },
  ],
})

const open = ({
  first = card('a'),
  next = [card('b'), card('c'), null],
  among = 'not',
  mayAnswer = true,
}: {
  first?: Item
  next?: (Item | null)[]
  among?: Answered
  mayAnswer?: boolean
} = {}) => {
  const coming = [...next]
  const client = {
    say: vi.fn<GamesClient['say']>(async ({ item }, said) => ({
      ok: true,
      value: { word: word(said.kind === 'answer' && said.yes, `word-${item}`) },
    })),
    takeBack: vi.fn<GamesClient['takeBack']>(async () => ({ ok: true, value: null })),
    next: vi.fn<GamesClient['next']>(async () => ({
      ok: true,
      value: { item: coming.shift() ?? null },
    })),
    fileUrl: (_game: string, file: string) => `/files/${file}`,
  }
  const onClose = vi.fn()
  render(
    <AnswerQuestions
      game="g1"
      line={{ id: 'postcards', asks: { waits: 3, yes: 0, no: 0 } }}
      first={first}
      among={among}
      mayAnswer={mayAnswer}
      client={client}
      onChanged={async () => {}}
      onClose={onClose}
    />,
  )
  return { client, onClose }
}

const button = (name: string) => screen.getByRole('button', { name })
const press = (name: string) => userEvent.click(button(name))
const key = (pressed: string, more = {}) =>
  fireEvent.keyDown(screen.getByRole('dialog'), { key: pressed, ...more })
const shows = (id: string) => screen.findByRole('dialog', { name: `Card ${id}` })
const refused: Awaited<ReturnType<GamesClient['say']>> = {
  ok: false,
  status: 503,
  error: { error: 'The studio is away', code: 'internal' },
}

beforeAll(allowModalDialogs)

describe('answering what a game asks', () => {
  it('goes on to the next one that waits with each answer, by its button or its key', async () => {
    const { client } = open()
    expect(screen.getByText('3 to answer')).toBeTruthy()
    await press('Hang it')
    await shows('b')
    expect(screen.getByText('2 to answer')).toBeTruthy()
    key('ArrowLeft')
    await shows('c')
    expect(client.say.mock.calls.map(([place, said]) => [place.item, said])).toEqual([
      ['a', { kind: 'answer', stop: 'card', yes: true }],
      ['b', { kind: 'answer', stop: 'card', yes: false }],
    ])
    key('ArrowRight')
    await screen.findByText('Nothing else waits.')
    expect(screen.getByText('0 to answer')).toBeTruthy()
  })

  it('takes the last answer back and shows that one again', async () => {
    const { client } = open()
    expect(button('Undo')).toHaveProperty('disabled', true)
    await press('Hang it')
    await shows('b')
    key('z', { ctrlKey: true })
    await shows('a')
    await waitFor(() => expect(client.takeBack).toHaveBeenCalledWith('g1', 'word-a'))
    expect(button('Hang it').getAttribute('aria-pressed')).toBe('false')
    expect(screen.getByText('3 to answer')).toBeTruthy()
    key('ArrowLeft')
    await shows('b')
  })

  it('brings back one whose answer was refused, with the reason', async () => {
    const { client, onClose } = open()
    client.say.mockResolvedValueOnce(refused)
    await press('Hang it')
    expect((await screen.findByRole('alert')).textContent).toBe('The studio is away')
    await shows('a')
    expect(button('Hang it').getAttribute('aria-pressed')).toBe('false')
    await press('Close')
    expect(onClose).toHaveBeenCalledOnce()
  })

  it('closes once all was heard, and not over a refusal that nobody saw', async () => {
    const { client, onClose } = open()
    let answer: (result: typeof refused) => void = () => {}
    client.say.mockReturnValueOnce(new Promise((resolve) => (answer = resolve)))
    await press('Hang it')
    await shows('b')
    await press('Close')
    expect(onClose).not.toHaveBeenCalled()
    await act(async () => answer(refused))
    await shows('a')
    expect(onClose).not.toHaveBeenCalled()
  })

  it('changes an answer that was given, and puts the former one back', async () => {
    const { client } = open({ first: card('a', [word(true)]), among: 'yes', next: [card('b')] })
    expect(button('Hang it').getAttribute('aria-pressed')).toBe('true')
    await press('Leave it')
    await shows('b')
    await press('Undo')
    await shows('a')
    await waitFor(() => expect(client.say).toHaveBeenCalledTimes(2))
    expect(client.say.mock.calls.at(-1)?.[1]).toMatchObject({ yes: true })
    expect(client.takeBack).not.toHaveBeenCalled()
    expect(client.next).toHaveBeenCalledWith(expect.anything(), 'yes')
  })

  it('says an answer that stands already once more, as the game may have moved on since', async () => {
    const { client } = open({ first: card('a', [word(true, 'word-old')]), among: 'yes' })
    await press('Hang it')
    await shows('b')
    expect(client.say).toHaveBeenCalledOnce()
  })

  it('asks nothing of anybody but the owner, who still goes through them', async () => {
    const { client } = open({ mayAnswer: false })
    expect(button('Hang it')).toHaveProperty('disabled', true)
    key('ArrowRight')
    await press('Next')
    await shows('b')
    await press('Back')
    await shows('a')
    expect(client.say).not.toHaveBeenCalled()
  })
})
