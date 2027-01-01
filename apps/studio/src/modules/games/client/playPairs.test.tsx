// Rules: docs/specs/011-games/games.md, What a person can play: find what differs, judge it, and go on.
import { fireEvent, render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { beforeAll, describe, expect, it, vi } from 'vitest'
import type { Item, ShownLine, Word } from '../../../shared/games/gamesApi'
import { allowModalDialogs } from '../../../test/modalDialogs'
import type { GamesClient } from './gamesClient'
import { atPlay, PlayPairs, type Tries } from './PlayPairs'

const TEN = '2030-01-02T10:00:00.000Z'
const NOW = new Date('2030-01-02T12:00:00.000Z')

const view = (id: string, name: string, said: Word[] = []): Item => ({
  id,
  line: 'views',
  name,
  at: TEN,
  said,
  results: [
    {
      stop: 'photo',
      pictures: [{ file: `${id}-a.webp` }, { file: `${id}-b.webp` }],
      play: {
        files: [`${id}-1.webp`, `${id}-2.webp`],
        ratio: 1,
        rings: [
          [20, 20, 5],
          [80, 80, 5],
        ],
        at: TEN,
      },
    },
  ],
})

const LINE: ShownLine = {
  id: 'views',
  stops: [{ id: 'photo', name: 'Side by side', wide: true }],
  items: [],
  more: false,
  plays: null,
  asks: null,
  audition: null,
}

const word: Word = {
  id: 'w1',
  kind: 'verdict',
  stop: 'photo',
  place: null,
  take: null,
  words: '',
  rating: 'good',
  yes: null,
  reach: 'item',
  by: 'Ada',
  mine: true,
  byAgent: false,
  at: NOW.toISOString(),
  state: 'said',
  heldBy: null,
  says: null,
  endedAt: null,
}

const open = ({
  item = view('ferry', 'The ferry'),
  next = view('mole', 'The mole'),
  maySteer = true,
  tries = new Map(),
}: { item?: Item; next?: Item | null; maySteer?: boolean; tries?: Tries } = {}) => {
  const client = {
    say: vi.fn<GamesClient['say']>(async () => ({ ok: true, value: { word } })),
    takeBack: vi.fn<GamesClient['takeBack']>(async () => ({ ok: true, value: null })),
    next: vi.fn<GamesClient['next']>(async () => ({ ok: true, value: { item: next } })),
    fileUrl: (_game: string, file: string) => `/files/${file}`,
  }
  const onClose = vi.fn()
  const { unmount } = render(
    <PlayPairs
      game="g1"
      line={LINE}
      first={atPlay(item)!}
      maySteer={maySteer}
      now={NOW}
      client={client}
      tries={tries}
      onChanged={async () => {}}
      onClose={onClose}
    />,
  )
  return { client, onClose, tries, unmount }
}

const photo = (name: 'Original' | 'Changed') =>
  screen.getByRole('button', { name: `${name} photo` })
/** Presses a spot of a photo, in hundredths of it. */
const pressAt = (name: 'Original' | 'Changed', x: number, y: number) => {
  const target = photo(name)
  target.getBoundingClientRect = () => new DOMRect(0, 0, 100, 100)
  fireEvent.click(target, { clientX: x, clientY: y, detail: 1 })
}
const press = (name: string) => userEvent.click(screen.getByRole('button', { name }))
const says = (words: string | RegExp) => expect(screen.getByText(words)).toBeTruthy()

beforeAll(allowModalDialogs)

describe('playing two pictures', () => {
  it('finds what differs on either photo, and asks for a verdict once all are found', () => {
    open()
    says('Find two differences. Press one on either photo.')
    pressAt('Original', 50, 50)
    says('Not there.')
    pressAt('Original', 20, 20)
    says('Found. One to go.')
    expect(screen.queryByRole('button', { name: 'Good' })).toBe(null)
    pressAt('Changed', 80, 80)
    says('All found.')
    says('2 of 2 found')
    expect(screen.getByRole('button', { name: 'Good' })).toBeTruthy()
  })

  it('is played by keyboard: the arrows move a cross, and Enter presses there', () => {
    open()
    const target = photo('Original')
    const key = (name: string, times: number, shiftKey = false) => {
      for (let one = 0; one < times; one += 1) fireEvent.keyDown(target, { key: name, shiftKey })
    }
    key('ArrowLeft', 1)
    key('ArrowLeft', 3, true)
    key('ArrowUp', 3, true)
    fireEvent.click(target, { detail: 0 })
    says('Found. One to go.')
  })

  it('says a rating at once, and the words with it when it goes on', async () => {
    const { client } = open()
    await press('Show me')
    await press('So-so')
    expect(client.say).toHaveBeenCalledWith(
      { game: 'g1', line: 'views', item: 'ferry' },
      {
        kind: 'verdict',
        stop: 'photo',
        of: 'ferry-2.webp',
        rating: 'so-so',
        played: { found: [null, null], hints: 0, missed: 0, wrong: [] },
      },
    )
    await userEvent.type(screen.getByRole('textbox'), 'The lamp looks pasted on')
    await press('Next')
    expect(client.say.mock.lastCall?.[1]).toMatchObject({
      rating: 'so-so',
      words: 'The lamp looks pasted on',
    })
    expect(await screen.findByRole('heading', { name: 'The mole' })).toBeTruthy()
  })

  it('says nothing for who goes on without a word, and goes back', async () => {
    const { client } = open()
    await press('Next')
    expect(await screen.findByRole('heading', { name: 'The mole' })).toBeTruthy()
    await press('Back')
    expect(screen.getByRole('heading', { name: 'The ferry' })).toBeTruthy()
    expect(client.say).not.toHaveBeenCalled()
  })

  it('sends along where it looked wrong, on the photo where it was seen', async () => {
    const { client, onClose } = open()
    await press('Looked wrong here')
    pressAt('Changed', 40, 60)
    says('Marked. Press another spot, or a mark to take it away.')
    await press('Close')
    expect(client.say.mock.lastCall?.[1]).toMatchObject({ played: { wrong: [[1, 40, 60]] } })
    expect(onClose).toHaveBeenCalled()
  })

  it('keeps what was not heard, with the reason, and still lets go at a second press', async () => {
    const { client, onClose, tries, unmount } = open()
    client.say.mockResolvedValue({
      ok: false,
      status: 409,
      error: { code: 'conflict', error: 'It was made anew' },
    })
    await press('Show me')
    await userEvent.type(screen.getByRole('textbox'), 'Too dark')
    await press('Next')
    expect((await screen.findByRole('alert')).textContent).toBe('It was made anew')
    expect(screen.getByRole('heading', { name: 'The ferry' })).toBeTruthy()
    await press('Close')
    expect(onClose).toHaveBeenCalled()
    unmount()
    open({ tries })
    expect(screen.getByRole<HTMLInputElement>('textbox').value).toBe('Too dark')
  })

  it('hints at what is left, and says when there is nothing more to play', async () => {
    open({ next: null })
    await press('Hint')
    says('One of them is inside the ring, top left.')
    await press('Next')
    expect(await screen.findByText('There is no other one that you have not judged.')).toBeTruthy()
  })

  it('stands as it was judged, and asks nothing of whoever may only look', async () => {
    open({ item: view('ferry', 'The ferry', [word]) })
    await press('Show me')
    expect(screen.getByRole('button', { name: 'Good' }).getAttribute('aria-pressed')).toBe('true')
  })

  it('lets whoever may only look play, and asks them nothing', async () => {
    const { client } = open({ maySteer: false })
    await press('Show me')
    expect(screen.queryByRole('button', { name: 'Good' })).toBe(null)
    await press('Next')
    expect(client.say).not.toHaveBeenCalled()
  })
})
