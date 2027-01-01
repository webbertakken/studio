// Rules: docs/specs/011-games/games.md: what the machine does is shown, a word goes in at any stop, and nothing waits for a
// person.
import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { type ReactNode, useState } from 'react'
import { describe, expect, it, vi } from 'vitest'
import type { AppView } from '../../../shared/apps'
import type { GameCard, House, Item, ShownLine, Word } from '../../../shared/games/gamesApi'
import { renderInRouter } from '../../../test/renderInRouter'
import type { OpenedStop } from './GameLines'
import type { GamesClient } from './gamesClient'
import { GamesPage, inOrder } from './GamesPage'
import { GiveAccess } from './GiveAccess'

const NOW = new Date('2030-01-02T12:00:00.000')
const TEN_AGO = new Date(NOW.getTime() - 600_000 + 1000).toISOString()

const word = (change: Partial<Word> = {}): Word => ({
  id: 'w1',
  kind: 'wish',
  stop: 'changes',
  place: null,
  take: null,
  words: 'Warmer light',
  rating: null,
  yes: null,
  reach: 'item',
  by: 'Ada',
  mine: true,
  byAgent: false,
  at: TEN_AGO,
  state: 'said',
  heldBy: null,
  says: null,
  endedAt: null,
  ...change,
})

const ferry = (change: Partial<Item> = {}): Item => ({
  id: 'ferry',
  line: 'views',
  name: 'The ferry at the quay',
  by: 'Lane 1',
  at: TEN_AGO,
  said: [],
  results: [
    { stop: 'photo', pictures: [{ file: 'photo.webp', alt: 'A quay' }], note: 'by Ada' },
    {
      stop: 'changes',
      pictures: [{ file: 'a.webp' }, { file: 'b.webp' }],
      now: { says: 'Lane 1 is at it', since: TEN_AGO },
      places: [
        {
          id: 'lamp',
          name: 'The lamp',
          stands: 'lit',
          takes: [
            { id: 'lit', file: 'lit.webp', name: 'The lamp is lit' },
            { id: 'out', file: 'out.webp', name: 'The lamp is out', by: 'Lane 1', at: TEN_AGO },
            {
              id: 'gone',
              file: 'gone.webp',
              name: 'No lamp',
              cannot: 'the rope would hang on nothing',
            },
          ],
        },
        {
          id: 'rope',
          name: 'The rope',
          stands: null,
          takes: [
            { id: 'long', file: 'long.webp', name: 'A long rope', why: 'It reaches the quay' },
          ],
        },
      ],
    },
  ],
  ...change,
})

const views = (change: Partial<ShownLine> = {}): ShownLine => ({
  id: 'views',
  stops: [
    { id: 'photo', name: 'Photo' },
    { id: 'changes', name: 'The changes' },
    { id: 'page', name: 'On the page' },
  ],
  choice: { says: 'The page follows by itself.', seconds: 30 },
  wish: { says: 'A lane hears it.' },
  wishForAll: { says: 'The older ones are looked at too.', seconds: 7200 },
  items: [ferry()],
  more: false,
  plays: null,
  asks: null,
  audition: null,
  ...change,
})

const game = (change: Partial<GameCard> = {}): GameCard => ({
  id: 'g1',
  name: 'Harbour Lights',
  slug: 'harbour-lights',
  may: 'owns',
  agents: 2,
  heardAt: TEN_AGO,
  lines: [views()],
  ...change,
})

const said = { ok: true, value: { word: word() } } as const

const page = (
  games: readonly GameCard[],
  change: { opened?: OpenedStop; shown?: string; apps?: ReadonlyArray<AppView> } = {},
  draw: (screen: ReactNode) => unknown = render,
) => {
  const client = {
    say: vi.fn<GamesClient['say']>(async () => said),
    takeBack: vi.fn<GamesClient['takeBack']>(async () => ({ ok: true, value: null })),
    fileUrl: (_game: string, file: string) => `/files/${file}`,
    next: vi.fn<GamesClient['next']>(async () => ({ ok: true, value: { item: null } })),
  }
  const calls = {
    onHear: vi.fn(),
    onShow: vi.fn(),
    onOlder: vi.fn(),
    onChanged: vi.fn(async () => {}),
  }
  const Held = () => {
    const [opened, setOpened] = useState<OpenedStop | null>(change.opened ?? null)
    return (
      <GamesPage
        games={games}
        names={games.map(({ id, name, slug, lines }) => ({
          id,
          name,
          slug,
          makes: lines.length > 0,
        }))}
        apps={change.apps ?? []}
        shown={change.shown ?? null}
        opened={opened}
        client={client}
        access={<a href="/games/access">Give access</a>}
        onOpen={setOpened}
        now={NOW}
        {...calls}
      />
    )
  }
  const drawn = draw(<Held />)
  return { client, drawn, ...calls }
}

const CHANGES = { game: 'g1', line: 'views', item: 'ferry', stop: 'changes' }
const press = (name: string | RegExp) => userEvent.click(screen.getByRole('button', { name }))

describe('the page of the games', () => {
  it('shows an item as the row of its stops, with who works where', () => {
    page([game()])
    expect(screen.getByText('Two agents are at work, at Harbour Lights.')).toBeTruthy()
    expect(screen.getByRole('button', { name: /Lane 1 is at it, since 11:50/ })).toBeTruthy()
    expect(screen.getByText('On the page: not yet')).toBeTruthy()
    expect(screen.getByRole('img', { name: 'A quay' })).toBeTruthy()
  })

  it('says so when no game is open, and when none has told of its work', () => {
    page([])
    expect(screen.getByText('No game is open to you yet.')).toBeTruthy()
    page([game({ lines: [] })])
    expect(screen.getByText('No game has told of its work yet.')).toBeTruthy()
  })

  it('puts games that agents are at first, then those with the newest work', () => {
    const older = game({ id: 'old', agents: 0, lines: [views({ items: [ferry({ at: '2029' })] })] })
    const newer = game({ id: 'new', agents: 0 })
    const quiet = game({ id: 'quiet', heardAt: null, lines: [] })
    const ids = inOrder([quiet, older, newer, game({ id: 'busy' })], NOW).map(({ id }) => id)
    expect(ids).toEqual(['busy', 'new', 'old', 'quiet'])
  })

  it('offers the games with something to make, and finds the others by typing', async () => {
    const piers = Array.from({ length: 12 }, (_, n) => game({ id: `g${n}`, name: `Pier ${n}` }))
    const { onShow } = page([...piers, game({ id: 'mill', name: 'Old Mill', lines: [] })])
    expect(screen.queryByRole('button', { name: 'Pier 11' })).toBeNull()

    await press(/^Find a game/)
    expect(screen.getAllByRole('option')).toHaveLength(12)
    await userEvent.type(screen.getByRole('combobox', { name: 'Find a game' }), 'p11')
    await userEvent.click(screen.getByRole('option', { name: 'Pier 11' }))
    expect(onShow).toHaveBeenLastCalledWith('g11')

    await press(/^Find a game/)
    await userEvent.type(screen.getByRole('combobox'), 'mill')
    const others = screen.getByRole('group', { name: 'Nothing to make yet' })
    expect(within(others).getByRole('option', { name: 'Old Mill' })).toBeTruthy()
    await userEvent.type(screen.getByRole('combobox'), 'zzz')
    expect(screen.getByText('No game by that name')).toBeTruthy()
  })

  it('holds the tools of a game, before it told of any work', async () => {
    const workbench: AppView = {
      id: 'workbench',
      name: 'Workbench',
      origin: 'https://workbench.test',
      icon: 'https://workbench.test/icon.svg',
      status: 'approved',
      entries: [
        { id: 'lamps', label: 'Lamps', path: '/lamps', game: 'harbour-lights' },
        { id: 'mill', label: 'Mill', path: '/mill', game: 'old-mill' },
        { id: 'papers', label: 'Papers', path: '/papers' },
      ],
      destinations: [],
      approvedScopes: [],
      pendingScopes: [],
      readAt: '2026-12-12T00:00:00.000Z',
      readErrors: null,
      installed: true,
      allowedMembers: null,
    }
    const quiet = [game({ lines: [] }), game({ id: 'g2', name: 'Pier', slug: 'pier', lines: [] })]

    await page([quiet[0]!], { shown: 'g1', apps: [workbench] }, renderInRouter).drawn
    const tools = within(screen.getByRole('navigation', { name: 'Tools of Harbour Lights' }))
    expect(tools.getAllByRole('link').map((link) => link.getAttribute('href'))).toEqual([
      '/apps/workbench/lamps',
    ])

    document.body.innerHTML = ''
    page(quiet, { apps: [workbench] })
    await press(/^Find a game/)
    const found = screen.getAllByRole('option').map((option) => option.textContent)
    expect(found).toEqual(['Harbour Lights'])

    document.body.innerHTML = ''
    page([quiet[0]!], { shown: 'g1', apps: [{ ...workbench, installed: false }] })
    expect(screen.queryByRole('link', { name: 'Lamps' })).toBeNull()
  })

  it('leads from one game back to all of them', async () => {
    const { onShow } = page([game(), game({ id: 'g2', name: 'Pier' })], { shown: 'g2' })
    await press(/^Find a game/)
    await userEvent.click(screen.getByRole('option', { name: 'All games' }))
    expect(onShow).toHaveBeenCalledWith(null)
  })

  it('goes to the game for older ones, and reads them there', async () => {
    const line = views({ more: true })
    const board = page([game({ lines: [line] })])
    await press('Show older ones')
    expect(board.onShow).toHaveBeenCalledWith('g1')
    document.body.innerHTML = ''
    const one = page([game({ lines: [line] })], { shown: 'g1' })
    await press('Show older ones')
    expect(one.onOlder).toHaveBeenCalledOnce()
  })
})

describe('sounds', () => {
  const sounds = (more: boolean) =>
    views({
      id: 'sound',
      plays: null,
      asks: null,
      audition: 'a1',
      more,
      items: [
        ferry({
          results: [
            {
              stop: 'photo',
              words: 'The ferry docks',
              now: { says: 'A judge listens', since: TEN_AGO },
            },
          ],
        }),
      ],
    })

  it('are heard and chosen in Audition, at their own moment', async () => {
    const { onHear } = page([game({ lines: [sounds(false)] })])
    const stop = screen.getByRole('link', { name: /The ferry docks/ })
    expect(stop.getAttribute('href')).toBe('/audition/a1?tab=sounds&moment=ferry')
    await userEvent.click(stop)
    expect(onHear).toHaveBeenCalledExactlyOnceWith({ game: 'a1', tab: 'sounds', moment: 'ferry' })
    expect(screen.queryByRole('button', { name: 'Show older ones' })).toBeNull()
  })

  it('say what is made for them, also when their game went quiet', () => {
    page([game({ heardAt: null, agents: 0, lines: [sounds(false)] })])
    expect(screen.getByRole('link', { name: /A judge listens, since 11:50/ })).toBeTruthy()
    expect(screen.getByText('Its sounds are being made')).toBeTruthy()
  })

  it('have their older ones there too', async () => {
    const { onHear } = page([game({ lines: [{ ...sounds(true), id: 'music' }] })])
    await press('Show older ones')
    expect(onHear).toHaveBeenCalledExactlyOnceWith({ game: 'a1', tab: 'music' })
  })
})

describe('a stop that is open', () => {
  it('opens and closes under its row', async () => {
    page([game()])
    await press(/Photo/)
    expect(screen.getByRole('region', { name: 'The ferry at the quay: Photo' })).toBeTruthy()
    await press(/Photo/)
    expect(screen.queryByRole('region', { name: /: Photo/ })).toBeNull()
  })

  it('says what follows before another take is used, and uses it once', async () => {
    const { client, onChanged } = page([game()], { opened: CHANGES })
    await press('The lamp is out')
    expect(screen.getByText('It takes about half a minute.')).toBeTruthy()
    await userEvent.dblClick(screen.getByRole('button', { name: 'Use this one' }))
    expect(client.say).toHaveBeenCalledExactlyOnceWith(
      { game: 'g1', line: 'views', item: 'ferry' },
      { kind: 'choice', stop: 'changes', place: 'lamp', take: 'out' },
    )
    expect(onChanged).toHaveBeenCalledOnce()
  })

  it('says why a take cannot stand there, and offers no press', async () => {
    page([game()], { opened: CHANGES })
    await press('No lamp')
    expect(screen.getByText(/the rope would hang on nothing/)).toBeTruthy()
    expect(screen.queryByRole('button', { name: 'Use this one' })).toBeNull()
  })

  it('takes a wish for this one, or for all, and says before the press what follows from each', async () => {
    const { client } = page([game()], { opened: CHANGES })
    await press('The rope')
    const field = screen.getByRole('textbox', { name: 'Say what should differ' })
    await userEvent.type(field, 'Shorter{Enter}')
    expect(client.say).toHaveBeenLastCalledWith(expect.anything(), {
      kind: 'wish',
      stop: 'changes',
      place: 'rope',
      words: 'Shorter',
      reach: 'item',
    })
    expect(field).toHaveProperty('value', '')
    await userEvent.type(field, 'Never red')
    expect(screen.getByText('A lane hears it.')).toBeTruthy()
    expect(screen.getByText('Nobody has timed it yet.')).toBeTruthy()
    await press('For all, old and new')
    expect(screen.getByText('The older ones are looked at too.')).toBeTruthy()
    expect(screen.getByText('It takes about 2 hours.')).toBeTruthy()
    expect(screen.queryByText('A lane hears it.')).toBeNull()
    await press('Say it')
    expect(client.say.mock.lastCall?.[1]).toMatchObject({ words: 'Never red', reach: 'line' })
  })

  it('keeps what is typed on while the words before it are on their way, and says those once', async () => {
    const { client } = page([game()], { opened: CHANGES })
    let answer: (value: typeof said) => void = () => undefined
    client.say.mockReturnValue(new Promise((resolve) => (answer = resolve)))
    const field = screen.getByRole('textbox', { name: 'Say what should differ' })
    await userEvent.type(field, 'Shorter{Enter}{Enter} and darker')
    answer(said)
    await vi.waitFor(() =>
      expect(screen.getByRole('button', { name: 'Say it' })).toHaveProperty('disabled', false),
    )
    expect(client.say).toHaveBeenCalledOnce()
    expect(field).toHaveProperty('value', 'Shorter and darker')
  })

  it('clears what was said before the page is read again', async () => {
    const { onChanged } = page([game()], { opened: CHANGES })
    onChanged.mockReturnValue(new Promise(() => undefined))
    const field = screen.getByRole('textbox', { name: 'Say what should differ' })
    await userEvent.type(field, 'Shorter{Enter}')
    expect(field).toHaveProperty('value', '')
  })

  it('keeps words that were not said yet while another stop is looked at', async () => {
    page([game()], { opened: CHANGES })
    const field = () => screen.getByRole('textbox', { name: 'Say what should differ' })
    await userEvent.type(field(), 'Shorter')
    await press(/Photo/)
    expect(field()).toHaveProperty('value', '')
    await press(/The changes/)
    expect(field()).toHaveProperty('value', 'Shorter')
  })

  it('keeps the words when they were not heard, and says why', async () => {
    const { client } = page([game()], { opened: CHANGES })
    client.say.mockResolvedValue({
      ok: false,
      status: 0,
      error: { error: 'The studio could not be reached', code: 'unavailable' },
    })
    const field = screen.getByRole('textbox', { name: 'Say what should differ' })
    await userEvent.type(field, 'Shorter{Enter}')
    expect((await screen.findByRole('alert')).textContent).toBe('The studio could not be reached')
    expect(field).toHaveProperty('value', 'Shorter')
  })

  it('says what became of each word, and takes back one that does not play yet', async () => {
    const words = [
      word({ id: 'w1', state: 'plays', says: 'On the page', by: 'Bo', mine: false, byAgent: true }),
      word({ id: 'w2', words: 'Never red', reach: 'line' }),
    ]
    const lines = [views({ items: [ferry({ said: words })] })]
    const { client } = page([game({ lines })], { opened: CHANGES })
    const list = within(screen.getByRole('list', { name: 'What was said' }))
    expect(list.getByText('Said by an agent. On the page')).toBeTruthy()
    expect(list.getByText(/For all, old and new. Heard 11:50/)).toBeTruthy()
    await userEvent.click(list.getByRole('button', { name: 'Take it back' }))
    expect(client.takeBack).toHaveBeenCalledExactlyOnceWith('g1', 'w2')
  })

  it('offers nothing to press to a person who may only look', async () => {
    page([game({ may: 'looks', lines: [views({ items: [ferry({ said: [word()] })] })] })], {
      opened: CHANGES,
    })
    await press('The lamp is out')
    for (const name of ['Use this one', 'Take it back', 'Say it'])
      expect(screen.queryByRole('button', { name })).toBeNull()
    expect(screen.queryByRole('textbox', { name: 'Say what should differ' })).toBeNull()
  })
})

const HOUSE: House = {
  id: 'h1',
  name: 'Quayside',
  heardAt: null,
  games: [
    { id: 'g1', name: 'Harbour Lights' },
    { id: 'g2', name: 'Pier' },
  ],
  people: [
    { id: 'u1', name: 'Bo', game: null, may: 'looks' },
    { id: 'u1', name: 'Bo', game: 'g2', may: 'steers' },
  ],
}

const access = (houses: readonly House[] = [HOUSE], members = [{ id: 'u2', name: 'Cy' }]) => {
  const done = { ok: true, value: null } as const
  const client = {
    give: vi.fn<GamesClient['give']>(async () => done),
    withdraw: vi.fn<GamesClient['withdraw']>(async () => done),
    addHouse: vi.fn<GamesClient['addHouse']>(async () => ({
      ok: true,
      value: { id: 'h2', key: 'sgk_new' },
    })),
    tieSheet: vi.fn<GamesClient['tieSheet']>(async () => done),
    rekey: vi.fn<GamesClient['rekey']>(async () => ({
      ok: true,
      value: { id: 'h1', key: 'sgk_again' },
    })),
  }
  render(
    <GiveAccess
      houses={houses}
      sheets={[
        { id: 's1', name: 'Harbour sounds', house: null },
        { id: 's2', name: 'Pier sounds', house: 'h1' },
      ]}
      members={members.map((one) => ({
        ...one,
        email: 'cy@studio.test',
        image: null,
        role: 'member',
        joinedAt: 0,
      }))}
      client={client}
      onChanged={vi.fn(async () => {})}
    />,
  )
  return client
}

describe('giving access', () => {
  it('gives all games of a house, those that come later too, to look at', async () => {
    const client = access()
    await userEvent.selectOptions(screen.getByLabelText('To'), 'Cy')
    await press('Give access')
    expect(client.give).toHaveBeenCalledExactlyOnceWith('h1', 'u2', { may: 'looks', game: null })
  })

  it('gives some games to steer, one by one', async () => {
    const client = access()
    await userEvent.selectOptions(screen.getByLabelText('To'), 'Cy')
    await userEvent.click(screen.getByRole('radio', { name: /Only some games/ }))
    expect(screen.getByRole('button', { name: 'Give access' })).toHaveProperty('disabled', true)
    for (const name of ['Harbour Lights', 'Pier', 'Harbour Lights']) await press(name)
    await userEvent.click(screen.getByRole('radio', { name: /Look and steer/ }))
    await press('Give access')
    expect(client.give).toHaveBeenCalledExactlyOnceWith('h1', 'u2', { may: 'steers', game: 'g2' })
  })

  it('ties a cue sheet to its house, and unties it', async () => {
    const client = access()
    await press('Harbour sounds')
    await press('Pier sounds')
    expect(client.tieSheet.mock.calls).toEqual([
      ['h1', 's1', true],
      ['h1', 's2', false],
    ])
  })

  it('takes back what was given, one grant at a time', async () => {
    const client = access()
    await press('Take back Pier from Bo')
    expect(client.withdraw).toHaveBeenCalledExactlyOnceWith('h1', 'u1', 'g2')
  })

  it('shows a key once: of a new house, and a new one only when it is asked for twice', async () => {
    const client = access()
    await userEvent.type(screen.getByLabelText('Add a house of games'), 'Pierside{Enter}')
    expect(client.addHouse).toHaveBeenCalledExactlyOnceWith('Pierside')
    expect(await screen.findByText('sgk_new')).toBeTruthy()
    await press('New key')
    expect(client.rekey).not.toHaveBeenCalled()
    await press('Make the new key')
    expect(await screen.findByText('sgk_again')).toBeTruthy()
  })

  it('says when there is nobody to give it to, and that a house was given to nobody', () => {
    access([{ ...HOUSE, people: [], heardAt: new Date().toISOString() }], [])
    expect(screen.getByText('Nobody but you sees its games.')).toBeTruthy()
    expect(screen.getByText(/Nobody else is in the team yet/)).toBeTruthy()
  })
})
